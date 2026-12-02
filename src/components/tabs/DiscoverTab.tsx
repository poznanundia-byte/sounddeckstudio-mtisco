import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Search,
  ExternalLink,
  Play,
  Pause,
  Download,
  CupSoda,
  Video,
  Music2,
  Upload,
  Sliders,
  ArrowRight,
  Radio,
  Disc3,
  Loader2,
  Users,
  CheckCircle2,
  X,
  SkipForward,
  ListMusic,
  Globe,
  Languages,
  Filter,
  CircleDot,
  Square,
  HardDrive,
  Share2,
  Sparkles,
  Copy,
  Check,
} from 'lucide-react';
import { SmartPlaylistModal } from '../discover/SmartPlaylistModal';
import { SpotifyStyleSearchShowcase } from '../discover/SpotifyStyleSearchShowcase';
import { AutoMixGenerator } from '../discover/AutoMixGenerator';
import {
  type DiscoverSearchCategory,
  SearchCategoryFilter,
} from '../discover/SearchCategoryFilter';
import { type User } from 'firebase/auth';
import {
  DRUM_PADS,
  type DrumPadId,
  type GlobalGrooveStyle,
  getAudioContext,
  renderGrooveBuffer,
  audioBufferToWavBlob,
  triggerBlobDownload,
} from '../../audio/studioAudio';
import {
  DISCOVER_CATALOG_TRACKS,
  type DiscoverCatalogRegion,
  type DiscoverCatalogTrack,
} from '../../audio/discoverCatalog';
import {
  clearOfflineAudioBlobs,
  getOfflineAudioBlob,
} from '../../audio/offlineLibraryDb';
import { useOfflineLibrary } from '../../hooks/useOfflineLibrary';
import { type PadSampleAssignment } from '../../firebase';
import {
  type DiscoverAlbumItem,
  type DiscoverArtistItem,
  type DiscoverNewReleaseItem,
  type GlobalSearchTrack,
  type OfflineLibraryTrack,
  type YoutubeMatchItem,
  type SoundCloudArtistProfile,
  type PersistentPlayerState,
} from '../../types/discoverPlayer';
import {
  detectActualAudioExtension,
  encodeAudioBufferToMp3Blob,
  encodeAudioBufferToWavBlob,
  isValidAudioBlobForExtension,
  triggerFileDownload,
} from '../../audio/exportEncoders';
import {
  AUTO_RECORD_FORMAT_OPTIONS,
  type AutoRecordFormat,
  buildCleanAudioFilename,
  canShareAudioFiles,
  saveOrShareAudioBlob,
  useAutoRecordSettings,
} from '../../audio/autoCaptureManager';
import {
  dispatchRecorderCommand,
  useRecorderBridgeState,
} from '../../audio/recorderBridge';
import {
  getCachedBackendAvailability,
  resolveApiUrl,
  safeApiFetch,
} from '../../services/apiClient';
import { getBotProtectionHeaders } from '../../services/recaptchaSecurity';
import { LiveLyricsShower } from '../LiveLyricsShower';
import { Mp3JuiceDownloadModal } from '../Mp3JuiceDownloadModal';
import { PullToRefreshContainer } from '../PullToRefreshContainer';
import {
  LYRICS_LANGUAGE_OPTIONS,
  getLyricsLanguageOption,
  scoreLyricsLanguageMatch,
  type LyricsLanguageCode,
} from '../../constants/lyricsLanguages';
import {
  buildStudioActionUrl,
  copyTextSafely,
  getShareableAppUrl,
} from '../../assets/studioAssets';

interface DiscoverTabProps {
  user: User | null;
  padAssignments: PadSampleAssignment[];
  persistentPlayer: PersistentPlayerState | null;
  onPlayGlobalTrack: (
    track: GlobalSearchTrack,
    mode: 'preview' | 'full',
    cachedVersions?: YoutubeMatchItem[],
    queueContext?: {
      queue: GlobalSearchTrack[];
      queueIndex: number;
      queueLabel?: string;
    }
  ) => void;
  onPlayCatalogTrack: (
    track: DiscoverCatalogTrack,
    queueContext?: {
      queue: GlobalSearchTrack[];
      queueIndex: number;
      queueLabel?: string;
    }
  ) => void;
  studioBpm?: number;
  onBpmChange?: (bpm: number) => void;
  onEnableContinuousLoop?: () => void;
  onAssignSampleToPad: (params: {
    padId: DrumPadId;
    sampleName: string;
    sourceType: 'catalog' | 'custom_audio';
    sourceTrackId: string;
    grooveStyle: GlobalGrooveStyle;
    bpm: number;
    sliceStartSec: number;
    sliceDurationSec: number;
    rawBuffer?: AudioBuffer;
  }) => Promise<{ savedToCloud: boolean }>;
  onRegisterCustomSample: (sample: { id: string; title: string; buffer: AudioBuffer }) => void;
  onNavigateToCreation: () => void;
  onOpenOfflineLibrary?: () => void;
  onOpenAuth: () => void;
  onSupportCreator: (recipient: {
    handle: string;
    name: string;
    role: 'artist' | 'creator' | 'dj' | 'owner';
  }) => void;
  currentTime?: number;
  duration?: number;
  isPlaying?: boolean;
  onSeekToTime?: (timeSec: number) => void;
  karaokeMode?: boolean;
  onToggleKaraoke?: () => void;
  onShareTrackToSocial?: (trackMeta: {
    title: string;
    artist: string;
    genre?: string;
    bpm?: number;
    source?: string;
    album?: string;
    durationSec?: number;
    musicalKey?: string;
    headline?: string;
    formattedPost?: string;
    workspaceUrl?: string;
    navigateToSocial?: boolean;
  }) => void;
}

const QUICK_GLOBAL_SEARCHES = [
  'Toxic Lyrikali',
  'Toxic Lyrikali Reminisce',
  'Time Toxic Lyrikali',
  'Water Tyla',
  'Last Last Burna Boy',
  'Not Like Us Kendrick Lamar',
];

function extractYouTubeId(url: string): string | null {
  const match = url.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  return match ? match[1] : null;
}

function formatDurationSec(sec: number): string {
  if (!sec || !Number.isFinite(sec)) return '0:00';
  const whole = Math.max(0, Math.floor(sec));
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface DiscoverSocialTrackMeta {
  id: string;
  title: string;
  artist: string;
  genre?: string;
  bpm?: number;
  source?: string;
  album?: string;
  durationSec?: number;
  musicalKey?: string;
}

function buildSocialTrackPost(meta: DiscoverSocialTrackMeta) {
  const workspaceUrl = buildStudioActionUrl(getShareableAppUrl(), {
    tab: 'creation',
    track: meta.title,
    artist: meta.artist,
  });
  const headline = `Now Spinning: ${meta.title} — ${meta.artist}`;
  const detailParts = [
    meta.genre ? `Genre: ${meta.genre}` : '',
    meta.bpm ? `${meta.bpm} BPM` : '',
    meta.musicalKey ? `Key: ${meta.musicalKey}` : '',
    meta.album && meta.album !== 'Single' ? `Album: ${meta.album}` : '',
    meta.durationSec && meta.durationSec > 0 ? `Length: ${formatDurationSec(meta.durationSec)}` : '',
    meta.source ? `Source: ${meta.source.toUpperCase()}` : '',
  ].filter(Boolean);

  const cleanTag = (raw: string) => raw.replace(/[^a-zA-Z0-9]+/g, '').slice(0, 24);
  const hashtags = [
    '#SoundDeckStudio',
    meta.genre ? `#${cleanTag(meta.genre)}` : '#MusicDiscovery',
    meta.artist ? `#${cleanTag(meta.artist)}` : '',
  ]
    .filter((t) => t.length > 1)
    .join(' ');

  const formattedPost = [
    `🎧 ${meta.title} — ${meta.artist}`,
    detailParts.length > 0 ? detailParts.join(' · ') : '',
    `Open in SoundDeck Studio Workspace: ${workspaceUrl}`,
    hashtags,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    headline,
    formattedPost,
    workspaceUrl,
    detailParts,
  };
}

export function DiscoverTab({
  user,
  padAssignments,
  persistentPlayer,
  onPlayGlobalTrack,
  onPlayCatalogTrack,
  studioBpm = 112,
  onBpmChange,
  onEnableContinuousLoop,
  onAssignSampleToPad,
  onRegisterCustomSample,
  onNavigateToCreation,
  onOpenOfflineLibrary,
  onOpenAuth,
  onSupportCreator,
  currentTime = 0,
  duration = 30,
  isPlaying = false,
  onSeekToTime,
  karaokeMode = false,
  onToggleKaraoke,
  onShareTrackToSocial,
}: DiscoverTabProps) {
  // Global Search State
  const [searchQuery, setSearchQuery] = useState('Toxic Lyrikali');
  const [activeShowcaseQuery, setActiveShowcaseQuery] = useState('Toxic Lyrikali');
  const [songTitleInput, setSongTitleInput] = useState('Reminisce');
  const [artistNameInput, setArtistNameInput] = useState('Toxic Lyrikali');
  const [streamDrawerActiveProvider, setStreamDrawerActiveProvider] = useState<'all' | 'youtube' | 'soundcloud' | 'mdundo' | 'deezer' | 'itunes' | 'audius'>('all');
  const [searchingGlobal, setSearchingGlobal] = useState(false);
  const [showSmartPlaylistModal, setShowSmartPlaylistModal] = useState(false);
  const [globalTracks, setGlobalTracks] = useState<GlobalSearchTrack[]>([]);
  const [searchAlbums, setSearchAlbums] = useState<DiscoverAlbumItem[]>([]);
  const [searchNewReleases, setSearchNewReleases] = useState<DiscoverNewReleaseItem[]>([]);
  const [searchArtists, setSearchArtists] = useState<DiscoverArtistItem[]>([]);
  const [searchCategoryFilter, setSearchCategoryFilter] = useState<DiscoverSearchCategory>('all');
  const userTypedSearchRef = useRef(false);
  const [mdundoTracks, setMdundoTracks] = useState<GlobalSearchTrack[]>([]);
  const [soundcloudTracks, setSoundcloudTracks] = useState<GlobalSearchTrack[]>([]);
  const [soundcloudArtists, setSoundcloudArtists] = useState<SoundCloudArtistProfile[]>([]);
  const [sourceFilter, setSourceFilter] = useState<'all' | 'mdundo' | 'soundcloud' | 'catalog'>('all');
  const [mdundoGenres, setMdundoGenres] = useState<Array<{ id: string; label: string }>>([
    { id: 'all', label: 'Trending Now' },
    { id: '155', label: 'Afrobeats' },
    { id: '7', label: 'Genge · Kenya' },
    { id: '246', label: 'Bongo Flava' },
    { id: '282', label: 'Amapiano' },
    { id: '5', label: 'Afro Pop' },
    { id: '1', label: 'Gospel' },
    { id: '143', label: 'Hip-Hop / Rap' },
    { id: '11', label: 'Benga' },
    { id: '3', label: 'Dancehall' },
    { id: '308', label: 'Instrumentals' },
  ]);
  const [mdundoSelectedGenre, setMdundoSelectedGenre] = useState<string>('all');
  const [mdundoCatalogTracks, setMdundoCatalogTracks] = useState<GlobalSearchTrack[]>([]);
  const [mdundoCatalogLoading, setMdundoCatalogLoading] = useState(false);
  const [mdundoCatalogQuery, setMdundoCatalogQuery] = useState('');
  const [lyricsLanguage, setLyricsLanguage] = useState<LyricsLanguageCode>(() => {
    try {
      const saved = window.localStorage.getItem('sounddeck_discover_lyrics_lang');
      if (saved && LYRICS_LANGUAGE_OPTIONS.some((opt) => opt.code === saved)) {
        return saved as LyricsLanguageCode;
      }
    } catch {
      // Safe fallback for restricted browsers
    }
    return 'auto';
  });
  const [strictLanguageFilter, setStrictLanguageFilter] = useState(false);
  const [selectedArtist, setSelectedArtist] = useState<SoundCloudArtistProfile | null>(null);
  const [artistTracks, setArtistTracks] = useState<GlobalSearchTrack[]>([]);
  const [artistViewTab, setArtistViewTab] = useState<'recent' | 'allTracks' | 'albums' | 'viewAll'>('recent');
  const [loadingArtistTracks, setLoadingArtistTracks] = useState(false);
  const [cachedYtMatches, setCachedYtMatches] = useState<YoutubeMatchItem[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [previewLoadingSample, setPreviewLoadingSample] = useState(false);
  const [socialShareToggles, setSocialShareToggles] = useState<Record<string, boolean>>({});
  const [copiedSocialDraftId, setCopiedSocialDraftId] = useState<string | null>(null);

  const handleToggleSocialShare = (meta: DiscoverSocialTrackMeta) => {
    const nextOn = !socialShareToggles[meta.id];
    setSocialShareToggles((prev) => ({
      ...prev,
      [meta.id]: nextOn,
    }));
    if (nextOn) {
      const built = buildSocialTrackPost(meta);
      onShareTrackToSocial?.({
        title: meta.title,
        artist: meta.artist,
        genre: meta.genre,
        bpm: meta.bpm,
        source: meta.source,
        album: meta.album,
        durationSec: meta.durationSec,
        musicalKey: meta.musicalKey,
        headline: built.headline,
        formattedPost: built.formattedPost,
        workspaceUrl: built.workspaceUrl,
        navigateToSocial: false,
      });
      setStatusMsg(
        `Formatted "${meta.title}" metadata + SoundDeck studio link for Social Hub.`
      );
    }
  };

  const handleOpenFormattedInSocialHub = (meta: DiscoverSocialTrackMeta) => {
    const built = buildSocialTrackPost(meta);
    setSocialShareToggles((prev) => ({
      ...prev,
      [meta.id]: true,
    }));
    onShareTrackToSocial?.({
      title: meta.title,
      artist: meta.artist,
      genre: meta.genre,
      bpm: meta.bpm,
      source: meta.source,
      album: meta.album,
      durationSec: meta.durationSec,
      musicalKey: meta.musicalKey,
      headline: built.headline,
      formattedPost: built.formattedPost,
      workspaceUrl: built.workspaceUrl,
      navigateToSocial: true,
    });
  };

  const handleCopySocialDraft = async (meta: DiscoverSocialTrackMeta) => {
    const built = buildSocialTrackPost(meta);
    const ok = await copyTextSafely(`${built.headline}\n\n${built.formattedPost}`);
    if (ok) {
      setCopiedSocialDraftId(meta.id);
      setStatusMsg(`Copied formatted Social Hub post for "${meta.title}".`);
      window.setTimeout(() => {
        setCopiedSocialDraftId((prev) => (prev === meta.id ? null : prev));
      }, 1800);
    }
  };

  useEffect(() => {
    try {
      window.localStorage.setItem('sounddeck_discover_lyrics_lang', lyricsLanguage);
    } catch {
      // Ignore storage errors in private browsing
    }
  }, [lyricsLanguage]);

  // MP3Juice Download Modal State
  const [mp3JuiceTargetTrack, setMp3JuiceTargetTrack] = useState<GlobalSearchTrack | null>(null);

  // Manual YouTube Link Lookup
  const [youtubeUrl, setYoutubeUrl] = useState('https://www.youtube.com/watch?v=ePCWAk4Xl8E');
  const [ytMeta, setYtMeta] = useState<{ title?: string; author_name?: string } | null>(null);
  const [ytLoading, setYtLoading] = useState(false);

  // Catalog Export & Pad Assignment
  const [discoverView, setDiscoverView] = useState<'explore' | 'offlineLibrary'>('explore');
  const [offlineFilter, setOfflineFilter] = useState('');
  const [autoRecordSettings, updateAutoRecordSettings] = useAutoRecordSettings();
  const recorderBridge = useRecorderBridgeState();
  const {
    tracks: offlineLibrary,
    saveTrack: saveToSharedOfflineLibrary,
    removeTrack: removeSharedOfflineTrack,
    clearLibrary: clearSharedOfflineLibrary,
  } = useOfflineLibrary();

  const toGlobalQueueTrack = (song: OfflineLibraryTrack): GlobalSearchTrack => ({
    id: song.id,
    title: song.title,
    artist: song.artist,
    album: song.album,
    genre: song.genre,
    durationSec: song.durationSec,
    coverUrl: song.coverUrl,
    previewUrl: song.previewUrl || '',
    fullAudioUrl: song.fullAudioUrl || '',
    youtubeVideoId: song.youtubeVideoId,
    soundcloudPermalink: song.soundcloudPermalink,
    soundcloudTrackId: song.soundcloudTrackId,
    mdundoTrackId: song.mdundoTrackId,
    mdundoSongPageUrl: song.mdundoSongPageUrl,
    source: (song.source as GlobalSearchTrack['source']) || 'deezer',
    score: 100,
  });

  const handlePlayOfflineTrackAt = (index: number, list: OfflineLibraryTrack[] = offlineLibrary) => {
    if (list.length === 0 || index < 0 || index >= list.length) return;
    const queue = list.map(toGlobalQueueTrack);
    onPlayGlobalTrack(queue[index], 'full', undefined, {
      queue,
      queueIndex: index,
      queueLabel: 'Offline Library',
    });
  };

  const saveConvertedTrackToOfflineLibrary = async (
    track: {
      id: string;
      title: string;
      artist: string;
      album?: string;
      genre?: string;
      durationSec?: number;
      coverUrl?: string;
      previewUrl?: string | null;
      fullAudioUrl?: string | null;
      youtubeVideoId?: string;
      soundcloudPermalink?: string;
      soundcloudTrackId?: number;
      mdundoTrackId?: string;
      mdundoSongPageUrl?: string;
      source?: string;
      format?: string;
    },
    blob: Blob,
    resolvedFullUrl?: string
  ) => {
    await saveToSharedOfflineLibrary(track, blob, resolvedFullUrl);
  };

  const [batchDownloading, setBatchDownloading] = useState(false);

  const handleBatchDownloadVisibleTracks = async (tracksList: GlobalSearchTrack[]) => {
    if (!tracksList || tracksList.length === 0) return;
    setBatchDownloading(true);
    setStatusMsg(`Batch downloading ${tracksList.length} tracks to Offline Library & sync queue...`);
    try {
      let successCount = 0;
      for (const track of tracksList) {
        try {
          await handleDownloadFullSongToDeviceAndLibrary(track);
          successCount++;
        } catch {
          // continue
        }
      }
      setStatusMsg(`Successfully batch downloaded ${successCount} of ${tracksList.length} tracks into Offline Library & sync queue.`);
    } catch {
      setStatusMsg('Batch download encountered errors.');
    } finally {
      setBatchDownloading(false);
    }
  };

  const handleDownloadFullSongToDeviceAndLibrary = async (track: {
    id: string;
    title: string;
    artist: string;
    album?: string;
    genre?: string;
    durationSec?: number;
    coverUrl?: string;
    previewUrl?: string | null;
    fullAudioUrl?: string | null;
    youtubeVideoId?: string;
    soundcloudPermalink?: string;
    soundcloudTrackId?: number;
    mdundoTrackId?: string;
    mdundoSongPageUrl?: string;
    source?: string;
    grooveStyle?: GlobalGrooveStyle;
    bpm?: number;
  }) => {
    setExportingId(track.id);
    setStatusMsg(null);
    try {
      const audioUrl = track.fullAudioUrl || track.previewUrl || '';
      let resolvedDuration = track.durationSec || 0;
      let isFullAudio = Boolean(track.fullAudioUrl || track.mdundoTrackId);
      let backendError = '';

      if (track.source !== 'catalog' && getCachedBackendAvailability() !== false) {
        const targetFmt = exportFormat === 'mp4' ? 'm4a' : exportFormat;
        try {
          const endpointUrl =
            track.mdundoTrackId && (track.source === 'mdundo' || !audioUrl)
              ? resolveApiUrl(
                  `/api/mdundo/download/${encodeURIComponent(track.mdundoTrackId)}?format=${targetFmt}&quality=320k&title=${encodeURIComponent(
                    track.title
                  )}&artist=${encodeURIComponent(track.artist)}`
                )
              : resolveApiUrl('/api/audio/convert');

          const shieldHeaders = endpointUrl.includes('/api/mdundo/download/')
            ? {}
            : await getBotProtectionHeaders('audio_convert_full').catch(() => ({}));
          const convRes =
            endpointUrl.includes('/api/mdundo/download/')
              ? await fetch(endpointUrl)
              : await fetch(endpointUrl, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', ...shieldHeaders },
                  body: JSON.stringify({
                    audioUrl,
                    title: track.title,
                    artist: track.artist,
                    soundcloudTrackId: track.soundcloudTrackId,
                    mdundoTrackId: track.mdundoTrackId,
                    youtubeVideoId: track.youtubeVideoId,
                    quality: '320k',
                    format: targetFmt,
                  }),
                });

          const convType = (convRes.headers.get('content-type') || '').toLowerCase();
          if (convRes.ok && !convType.includes('text/html') && !convType.includes('application/json')) {
            const blob = await convRes.blob();
            const actualExt = (await detectActualAudioExtension(blob)) || targetFmt;
            const isValid = await isValidAudioBlobForExtension(blob, actualExt);
            if (isValid) {
              const modeHeader = convRes.headers.get('X-Audio-Mode');
              const durHeader = Number(convRes.headers.get('X-Audio-Duration-Sec') || 0);
              const sourceHeader = convRes.headers.get('X-Audio-Source') || '';
              isFullAudio = modeHeader !== 'preview';
              if (durHeader > 0) resolvedDuration = durHeader;

              const slug = track.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'sounddeck-track';
              const artistSlug = track.artist.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'artist';
              const fileName = `${slug}-${artistSlug}.${actualExt}`;
              await saveOrShareAudioBlob(blob, fileName, false);

              let resolvedUrl = track.fullAudioUrl || (track.mdundoTrackId ? `https://mdundo.com/stream/${track.mdundoTrackId}` : undefined);
              if (!resolvedUrl) {
                const rfRes = await safeApiFetch<{ url?: string; isFull?: boolean; durationSec?: number }>(
                  `/api/discover/resolve-full?title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(
                    track.artist
                  )}&audioUrl=${encodeURIComponent(audioUrl)}${
                    track.soundcloudTrackId ? `&soundcloudTrackId=${track.soundcloudTrackId}` : ''
                  }`
                );
                if (rfRes.ok && rfRes.data) {
                  if (rfRes.data.isFull && rfRes.data.url) resolvedUrl = rfRes.data.url;
                  if (rfRes.data.durationSec && !resolvedDuration) resolvedDuration = rfRes.data.durationSec;
                }
              }

              await saveConvertedTrackToOfflineLibrary(
                { ...track, durationSec: resolvedDuration || track.durationSec, format: actualExt },
                blob,
                resolvedUrl
              );

              setStatusMsg(
                isFullAudio
                  ? `Downloaded full song "${track.title}" (.${actualExt.toUpperCase()}${
                      sourceHeader ? ` via ${sourceHeader}` : ''
                    }) to your device & Offline Library.`
                  : `Saved 30s official preview of "${track.title}" (.${actualExt.toUpperCase()}) to your device & Offline Library.`
              );
              return;
            }
          } else if (convType.includes('application/json')) {
            const errJson = (await convRes.json().catch(() => null)) as { error?: string } | null;
            if (errJson?.error) backendError = errJson.error;
          }
        } catch {
          // Continue to direct stream verification below
        }
      }

      // Built-in studio instrumental catalog track OR verified client-side direct audio stream (NEVER substitute fake beat for searched artist songs!)
      let blob: Blob | null = null;
      let targetExt: 'mp3' | 'wav' | 'ogg' | 'm4a' = exportFormat === 'wav' ? 'wav' : 'mp3';

      if (track.source === 'catalog') {
        const buf = await renderGrooveBuffer(track.grooveStyle || 'afro', track.bpm || 112, 16);
        resolvedDuration = Math.round(buf.duration);
        blob =
          targetExt === 'wav'
            ? encodeAudioBufferToWavBlob(buf, 16)
            : encodeAudioBufferToMp3Blob(buf, 192);
      } else if (audioUrl) {
        const fetchUrl =
          getCachedBackendAvailability() !== false
            ? resolveApiUrl(`/api/discover/preview-proxy?url=${encodeURIComponent(audioUrl)}`)
            : audioUrl;
        const proxyRes = await fetch(fetchUrl);
        const proxyType = (proxyRes.headers.get('content-type') || '').toLowerCase();
        if (proxyRes.ok && !proxyType.includes('text/html') && !proxyType.includes('application/json')) {
          const rawBytes = await proxyRes.arrayBuffer();
          const rawBlob = new Blob([rawBytes], { type: proxyType || 'audio/mpeg' });
          const detectedRawExt = await detectActualAudioExtension(rawBlob);
          if (detectedRawExt === 'mp3' && targetExt === 'mp3') {
            blob = rawBlob;
            targetExt = 'mp3';
          } else {
            const decodedBuf = await getAudioContext().decodeAudioData(rawBytes.slice(0));
            resolvedDuration = Math.round(decodedBuf.duration);
            isFullAudio = Boolean(track.fullAudioUrl) && decodedBuf.duration >= 38;
            blob =
              targetExt === 'wav'
                ? encodeAudioBufferToWavBlob(decodedBuf, 16)
                : encodeAudioBufferToMp3Blob(decodedBuf, 192);
          }
        }
      }

      if (!blob) {
        throw new Error(
          backendError ||
            `No downloadable full audio stream found for "${track.title}" across Mdundo, SoundCloud, Audius, or Archive. Play the full track via the YouTube player or open Convert & Download to retry.`
        );
      }

      const finalExt = (await detectActualAudioExtension(blob)) || targetExt;
      const slug = track.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'sounddeck-track';
      const artistSlug = track.artist.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'artist';
      await saveOrShareAudioBlob(blob, `${slug}-${artistSlug}.${finalExt}`, false);
      await saveConvertedTrackToOfflineLibrary(
        { ...track, durationSec: resolvedDuration || track.durationSec, format: finalExt },
        blob,
        audioUrl || undefined
      );
      setStatusMsg(
        `Saved verified .${finalExt.toUpperCase()} "${track.title}" to your device (phone, tablet & desktop ready) and Offline Library.`
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setExportingId(null);
    }
  };

  const handleRemoveOfflineSong = (id: string) => {
    void removeSharedOfflineTrack(id);
  };

  const handleClearOfflineLibrary = () => {
    void clearSharedOfflineLibrary();
    void clearOfflineAudioBlobs();
  };

  const [customTrack, setCustomTrack] = useState<{ id: string; title: string; buffer: AudioBuffer } | null>(null);
  const [exportFormat, setExportFormat] = useState<'wav' | 'mp3' | 'ogg' | 'mp4'>('mp3');
  const [catalogRegionFilter, setCatalogRegionFilter] = useState<'all' | DiscoverCatalogRegion>('all');
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [padTargets, setPadTargets] = useState<Record<string, DrumPadId>>({
    'trk-1': 'logDrum',
    'trk-2': 'rhodesC',
    'trk-3': 'pluck',
    custom: 'airhorn',
  });
  const [sliceOffsets, setSliceOffsets] = useState<Record<string, number>>({
    'trk-1': 0,
    'trk-2': 0,
    'trk-3': 0,
    custom: 0,
  });
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [lastAssignedPad, setLastAssignedPad] = useState<string | null>(null);

  const encodedQuery = encodeURIComponent(searchQuery.trim() || 'new music');
  const mp3JuiceSearchUrl = `https://mp3juices.cc/?q=${encodedQuery}`;
  const youtubeSearchUrl = `https://www.youtube.com/results?search_query=${encodedQuery}`;
  const ytVideoId = extractYouTubeId(youtubeUrl);

  const runGlobalSearch = useCallback(async (rawQuery: string) => {
    const q = rawQuery.trim();
    if (!q) return;
    userTypedSearchRef.current = false;
    setSearchQuery(q);
    setActiveShowcaseQuery(q);
    setSearchingGlobal(true);
    setSearchError(null);
    setSelectedArtist(null);
    setArtistTracks([]);
    try {
      const apiRes = await safeApiFetch<{
        tracks?: GlobalSearchTrack[];
        albums?: DiscoverAlbumItem[];
        newReleases?: DiscoverNewReleaseItem[];
        artists?: DiscoverArtistItem[];
        youtubeMatches?: YoutubeMatchItem[];
        soundcloudTracks?: GlobalSearchTrack[];
        soundcloudArtists?: SoundCloudArtistProfile[];
        mdundoTracks?: GlobalSearchTrack[];
        error?: string;
      }>(`/api/discover/search?q=${encodeURIComponent(q)}`);

      if (apiRes.ok && apiRes.data) {
        const tracks = apiRes.data.tracks || [];
        setGlobalTracks(tracks);
        setSearchAlbums(apiRes.data.albums || []);
        setSearchNewReleases(apiRes.data.newReleases || []);
        setSearchArtists(apiRes.data.artists || []);
        setMdundoTracks(apiRes.data.mdundoTracks || []);
        setSoundcloudTracks(apiRes.data.soundcloudTracks || []);
        setSoundcloudArtists(apiRes.data.soundcloudArtists || []);
        setCachedYtMatches(apiRes.data.youtubeMatches || []);
        if (tracks.length === 0 && (apiRes.data.albums || []).length === 0) {
          setSearchError(`No tracks matched "${q}". Try adding artist name or song title.`);
        }
        return;
      }

      if (!apiRes.isStaticFallback) {
        throw new Error(apiRes.error || 'Global search failed');
      }

      // Static hosting fallback (GitHub Pages / offline-capable): query public iTunes HTTPS catalog directly + local studio catalog
      const matchingLocal: GlobalSearchTrack[] = DISCOVER_CATALOG_TRACKS.filter(
        (t) =>
          t.title.toLowerCase().includes(q.toLowerCase()) ||
          t.artist.toLowerCase().includes(q.toLowerCase()) ||
          t.genre.toLowerCase().includes(q.toLowerCase())
      ).map((t, idx) => ({
        id: t.id,
        title: t.title,
        artist: t.artist,
        album: `${t.genre} Studio Pack`,
        genre: t.genre,
        durationSec: 45,
        coverUrl: t.coverUrl,
        previewUrl: '',
        source: 'catalog',
        score: 85 - idx,
      }));

      let itunesTracks: GlobalSearchTrack[] = [];
      let fallbackAlbums: DiscoverAlbumItem[] = [];
      const fallbackNewReleases: DiscoverNewReleaseItem[] = [];
      const fallbackArtistsMap = new Map<string, DiscoverArtistItem>();

      try {
        const [itunesSongRes, itunesAlbumRes] = await Promise.all([
          fetch(
            `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=15&sort=recent`
          ),
          fetch(
            `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=album&limit=12&sort=recent`
          ),
        ]);

        if (itunesSongRes.ok) {
          const itunesData = (await itunesSongRes.json()) as {
            results?: {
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
            }[];
          };
          itunesTracks = (itunesData.results || [])
            .filter((item) => item.trackName && item.artistName)
            .map((item, idx) => ({
              id: `itunes_${item.trackId || idx}`,
              title: item.trackName || 'Untitled',
              artist: item.artistName || 'Unknown Artist',
              album: item.collectionName || 'Single',
              genre: item.primaryGenreName || 'Music',
              durationSec: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 30,
              coverUrl: (item.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
              previewUrl: item.previewUrl || '',
              itunesCollectionId: item.collectionId,
              releaseDate: item.releaseDate,
              source: 'itunes',
              score: 98 - idx,
            }));
        }

        if (itunesAlbumRes.ok) {
          const albData = (await itunesAlbumRes.json()) as {
            results?: {
              collectionId?: number;
              collectionName?: string;
              artistName?: string;
              artworkUrl100?: string;
              releaseDate?: string;
              trackCount?: number;
              primaryGenreName?: string;
            }[];
          };
          fallbackAlbums = (albData.results || [])
            .filter((a) => a.collectionId && a.collectionName)
            .map((alb, idx) => {
              const releaseDate = alb.releaseDate || '';
              const releaseYear = releaseDate.slice(0, 4) || String(new Date().getFullYear());
              const count = alb.trackCount || 1;
              const lowerTitle = (alb.collectionName || '').toLowerCase();
              const recordType: 'album' | 'ep' | 'single' = lowerTitle.includes(' - ep')
                ? 'ep'
                : lowerTitle.includes(' - single') || count <= 3
                ? 'single'
                : count <= 6
                ? 'ep'
                : 'album';
              return {
                id: `it_alb_${alb.collectionId}`,
                title: alb.collectionName || 'Album',
                artist: alb.artistName || 'Artist',
                coverUrl: (alb.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
                releaseDate,
                releaseYear,
                trackCount: count,
                recordType,
                genre: alb.primaryGenreName,
                itunesCollectionId: alb.collectionId,
                source: 'itunes' as const,
                score: 95 - idx,
              };
            })
            .sort((a, b) => (b.releaseDate || '').localeCompare(a.releaseDate || ''));
        }
      } catch {
        // Offline or blocked network — fall back to studio catalog tracks cleanly
      }

      for (const trk of itunesTracks) {
        const key = trk.artist.toLowerCase();
        if (!fallbackArtistsMap.has(key)) {
          fallbackArtistsMap.set(key, {
            id: `art_${key.replace(/[^a-z0-9]/g, '')}`,
            name: trk.artist,
            pictureUrl: trk.coverUrl,
            source: 'catalog',
          });
        }
      }

      for (const alb of fallbackAlbums) {
        fallbackNewReleases.push({
          id: `nr_${alb.id}`,
          title: alb.title,
          artist: alb.artist,
          album: alb.title,
          coverUrl: alb.coverUrl,
          releaseDate: alb.releaseDate,
          releaseLabel: alb.releaseDate ? alb.releaseDate.slice(0, 10) : alb.releaseYear,
          kind: alb.recordType,
          itunesCollectionId: alb.itunesCollectionId,
          albumRef: alb,
        });
      }

      const combined = [...itunesTracks, ...matchingLocal];
      setGlobalTracks(combined);
      setSearchAlbums(fallbackAlbums);
      setSearchNewReleases(fallbackNewReleases.slice(0, 10));
      setSearchArtists(Array.from(fallbackArtistsMap.values()).slice(0, 8));
      setSoundcloudTracks([]);
      setSoundcloudArtists([]);
      setCachedYtMatches([]);
      if (combined.length === 0) {
        setSearchError(`No tracks matched "${q}" in static catalog mode. Try another keyword.`);
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Unable to reach global music catalog.');
    } finally {
      setSearchingGlobal(false);
    }
  }, []);

  const handleInspectArtist = async (artist: SoundCloudArtistProfile) => {
    if (selectedArtist?.id === artist.id) {
      setSelectedArtist(null);
      setArtistTracks([]);
      return;
    }
    setSelectedArtist(artist);
    setArtistViewTab('recent');
    setLoadingArtistTracks(true);
    setArtistTracks([]);
    try {
      const res = await safeApiFetch<{ tracks?: GlobalSearchTrack[] }>(
        `/api/discover/soundcloud-artist?id=${artist.id}`
      );
      setArtistTracks(res.ok && res.data?.tracks ? res.data.tracks : []);
    } catch {
      setArtistTracks([]);
    } finally {
      setLoadingArtistTracks(false);
    }
  };

  const loadMdundoCatalog = useCallback(async (genre = 'all', q = '') => {
    setMdundoCatalogLoading(true);
    setMdundoSelectedGenre(genre);
    try {
      const qs = q.trim()
        ? `/api/mdundo/catalog?q=${encodeURIComponent(q.trim())}&limit=18`
        : `/api/mdundo/catalog?genre=${encodeURIComponent(genre)}&limit=18`;
      const res = await safeApiFetch<{
        tracks?: GlobalSearchTrack[];
        genres?: Array<{ id: string; label: string }>;
      }>(qs);
      if (res.ok && res.data) {
        if (Array.isArray(res.data.genres) && res.data.genres.length > 0) {
          setMdundoGenres(res.data.genres);
        }
        setMdundoCatalogTracks(res.data.tracks || []);
      }
    } catch {
      // Keep current Mdundo tracks on transient failure
    } finally {
      setMdundoCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    runGlobalSearch('Toxic Lyrikali');
    loadMdundoCatalog('all');
  }, [runGlobalSearch, loadMdundoCatalog]);

  // Spotify-style live debounced search as the user types a song or artist
  useEffect(() => {
    if (!userTypedSearchRef.current) return;
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) return;
    const timer = window.setTimeout(() => {
      if (userTypedSearchRef.current) {
        void runGlobalSearch(trimmed);
      }
    }, 650);
    return () => window.clearTimeout(timer);
  }, [searchQuery, runGlobalSearch]);

  // Decode any global track's preview audio into an editable AudioBuffer for Beat Pads or Export
  const handleLoadPreviewIntoSampler = async (track: GlobalSearchTrack) => {
    const audioUrl = track.fullAudioUrl || track.previewUrl;
    if (!audioUrl && !track.mdundoTrackId) {
      setStatusMsg(`"${track.title}" only has an embedded stream; upload an audio file below to chop onto Beat Pads.`);
      return;
    }
    setPreviewLoadingSample(true);
    setStatusMsg(null);
    try {
      const fetchUrl =
        track.mdundoTrackId && getCachedBackendAvailability() !== false
          ? resolveApiUrl(`/api/mdundo/stream/${encodeURIComponent(track.mdundoTrackId)}`)
          : getCachedBackendAvailability() !== false
          ? resolveApiUrl(`/api/discover/preview-proxy?url=${encodeURIComponent(audioUrl)}`)
          : audioUrl;
      const res = await fetch(fetchUrl);
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || contentType.includes('text/html')) {
        throw new Error('Could not fetch audio preview bytes');
      }
      const arr = await res.arrayBuffer();
      const ctx = getAudioContext();
      const decoded = await ctx.decodeAudioData(arr);
      const label = `${track.title} · ${track.artist}`;
      const sampleId = `global_${track.id}_${Date.now()}`;
      setCustomTrack({ id: sampleId, title: label, buffer: decoded });
      onRegisterCustomSample({ id: sampleId, title: label, buffer: decoded });
      setStatusMsg(`Loaded "${label}" preview (${decoded.duration.toFixed(1)}s) into the Converter & Beat Pad Mapper below.`);
    } catch {
      setStatusMsg('Could not decode preview audio stream for chopping.');
    } finally {
      setPreviewLoadingSample(false);
    }
  };

  const handleLookupYoutube = async (): Promise<{ title?: string; author_name?: string } | null> => {
    setYtLoading(true);
    setStatusMsg(null);
    try {
      const res = await safeApiFetch<{ title?: string; author_name?: string; thumbnail_url?: string }>(
        `/api/youtube/oembed?url=${encodeURIComponent(youtubeUrl)}`
      );
      if (res.ok && res.data) {
        setYtMeta(res.data);
        return res.data;
      }
      const vidId = extractYouTubeId(youtubeUrl);
      if (vidId) {
        const fallbackMeta = {
          title: `YouTube Video (${vidId})`,
          author_name: 'YouTube Embedded Player',
        };
        setYtMeta(fallbackMeta);
        return fallbackMeta;
      }
      throw new Error(res.error || 'Could not inspect YouTube link');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to fetch YouTube info.');
      return null;
    } finally {
      setYtLoading(false);
    }
  };

  const handlePlayAndAutoRecordYoutubeDeck = async () => {
    const vidId = extractYouTubeId(youtubeUrl);
    if (!vidId) {
      setStatusMsg('Paste a valid YouTube link first so it can play & auto-record.');
      return;
    }
    const meta = ytMeta?.title ? ytMeta : await handleLookupYoutube();
    const rawTitle = meta?.title || `YouTube Track (${vidId})`;
    const rawAuthor = meta?.author_name || 'YouTube Audio';
    let parsedTitle = rawTitle;
    let parsedArtist = rawAuthor;
    const dashIdx = rawTitle.indexOf(' - ');
    if (dashIdx > 1 && dashIdx < rawTitle.length - 3) {
      parsedArtist = rawTitle.slice(0, dashIdx).trim();
      parsedTitle = rawTitle.slice(dashIdx + 3).trim();
    }

    const ytTrack: GlobalSearchTrack = {
      id: `yt_${vidId}`,
      title: parsedTitle,
      artist: parsedArtist,
      album: 'YouTube Direct Stream',
      genre: 'YouTube Music',
      durationSec: 210,
      coverUrl: `https://i.ytimg.com/vi/${vidId}/hqdefault.jpg`,
      previewUrl: '',
      youtubeVideoId: vidId,
      source: 'youtube',
      score: 100,
    };

    if (!autoRecordSettings.autoRecordToOffline) {
      updateAutoRecordSettings({ autoRecordToOffline: true });
    }
    onPlayGlobalTrack(ytTrack, 'full', cachedYtMatches, {
      queue: [ytTrack],
      queueIndex: 0,
      queueLabel: 'YouTube Direct Deck',
    });
    setStatusMsg(
      `Playing "${ytTrack.title}" in Studio Player — Auto-Recording (${autoRecordSettings.captureFormat.toUpperCase()}) is active.`
    );
  };

  const handleQuickDownloadOfflineTrack = async (song: OfflineLibraryTrack, preferShare = false) => {
    setExportingId(song.id);
    setStatusMsg(null);
    try {
      const cachedBlob = await getOfflineAudioBlob(song.id);
      if (cachedBlob && cachedBlob.size >= 1024) {
        const ext = (await detectActualAudioExtension(cachedBlob)) || (song.format as AutoRecordFormat) || 'mp3';
        const fileName = buildCleanAudioFilename(song.title, song.artist, ext);
        await saveOrShareAudioBlob(cachedBlob, fileName, preferShare);
        setStatusMsg(`Saved "${song.title}" (.${ext.toUpperCase()}) on your device.`);
        return;
      }
      await handleDownloadFullSongToDeviceAndLibrary(toGlobalQueueTrack(song));
    } finally {
      setExportingId(null);
    }
  };

  const handleUploadCustomTrack = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const ab = await file.arrayBuffer();
      const ctx = getAudioContext();
      const decoded = await ctx.decodeAudioData(ab);
      const cleanTitle = file.name.replace(/\.[^/.]+$/, '');
      const sampleId = `custom_${Date.now()}`;
      setCustomTrack({ id: sampleId, title: cleanTitle, buffer: decoded });
      onRegisterCustomSample({ id: sampleId, title: cleanTitle, buffer: decoded });
      setStatusMsg(`Loaded "${file.name}" for multi-format export or beat pad assignment.`);
    } catch {
      setStatusMsg('Could not decode uploaded audio file.');
    }
  };

  const handleAssignTrackToPad = async (
    key: string,
    payload: {
      sampleName: string;
      sourceType: 'catalog' | 'custom_audio';
      sourceTrackId: string;
      grooveStyle: GlobalGrooveStyle;
      bpm: number;
      rawBuffer?: AudioBuffer;
    }
  ) => {
    const targetPadId = padTargets[key] || 'pluck';
    const sliceStart = sliceOffsets[key] || 0;
    const padConfig = DRUM_PADS.find((p) => p.id === targetPadId);

    setAssigningId(key);
    setStatusMsg(null);
    try {
      const { savedToCloud } = await onAssignSampleToPad({
        padId: targetPadId,
        sampleName: payload.sampleName,
        sourceType: payload.sourceType,
        sourceTrackId: payload.sourceTrackId,
        grooveStyle: payload.grooveStyle,
        bpm: payload.bpm,
        sliceStartSec: sliceStart,
        sliceDurationSec: 1.5,
        rawBuffer: payload.rawBuffer,
      });
      setLastAssignedPad(padConfig?.label || targetPadId);
      setStatusMsg(
        savedToCloud
          ? `Assigned "${payload.sampleName}" (${sliceStart.toFixed(1)}s chop) to pad [${padConfig?.keyBind}] ${padConfig?.label} and saved to Firestore.`
          : `Assigned "${payload.sampleName}" to pad [${padConfig?.keyBind}] ${padConfig?.label} for this session. Sign in to save in Firestore.`
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to assign sample to pad.');
    } finally {
      setAssigningId(null);
    }
  };

  const handleDownloadTrack = async (
    id: string,
    title: string,
    grooveStyle?: GlobalGrooveStyle,
    bpm = 120,
    existingBuffer?: AudioBuffer
  ) => {
    setExportingId(id);
    setStatusMsg(null);
    try {
      const buffer = existingBuffer || (await renderGrooveBuffer(grooveStyle || 'afro', bpm, 4));
      const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');

      if (exportFormat === 'wav') {
        const blob = audioBufferToWavBlob(buffer);
        triggerBlobDownload(blob, `${slug}.wav`);
        setStatusMsg(`Downloaded "${title}" as lossless PCM .wav.`);
      } else if (exportFormat === 'mp3') {
        const mp3Blob = encodeAudioBufferToMp3Blob(buffer, 192);
        triggerBlobDownload(mp3Blob, `${slug}.mp3`);
        setStatusMsg(`Exported "${title}" as valid 192 kbps .mp3 audio.`);
      } else if (exportFormat === 'ogg') {
        if (getCachedBackendAvailability() !== false) {
          const wavBlob = encodeAudioBufferToWavBlob(buffer, 16);
          const arrBuf = await wavBlob.arrayBuffer();
          const b64 = btoa(
            new Uint8Array(arrBuf).reduce((acc, byte) => acc + String.fromCharCode(byte), '')
          );
          const shieldHeaders = await getBotProtectionHeaders('audio_convert_ogg').catch(() => ({}));
          const convRes = await fetch(resolveApiUrl('/api/audio/convert'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...shieldHeaders },
            body: JSON.stringify({ audioBase64: b64, title, format: 'ogg', quality: '192k' }),
          });
          if (convRes.ok) {
            const oggBlob = await convRes.blob();
            if (await isValidAudioBlobForExtension(oggBlob, 'ogg')) {
              triggerBlobDownload(oggBlob, `${slug}.ogg`);
              setStatusMsg(`Exported "${title}" as verified .ogg Vorbis audio.`);
              return;
            }
          }
        }
        const wavFallback = encodeAudioBufferToWavBlob(buffer, 16);
        triggerBlobDownload(wavFallback, `${slug}.wav`);
        setStatusMsg(`Exported "${title}" as lossless .wav.`);
      } else if (exportFormat === 'mp4') {
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 360;
        const cCtx = canvas.getContext('2d')!;
        const stream = canvas.captureStream(24);
        const aCtx = getAudioContext();
        const dest = aCtx.createMediaStreamDestination();
        const src = aCtx.createBufferSource();
        src.buffer = buffer;
        src.connect(dest);
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));

        const rec = new MediaRecorder(stream);
        const chunks: Blob[] = [];
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunks.push(ev.data);
        };
        const done = new Promise<Blob>((resolve) => {
          rec.onstop = () => resolve(new Blob(chunks, { type: 'video/mp4' }));
        });

        let frame = 0;
        const drawTimer = window.setInterval(() => {
          frame++;
          cCtx.fillStyle = '#0B0D10';
          cCtx.fillRect(0, 0, 640, 360);
          cCtx.fillStyle = '#F59E0B';
          cCtx.font = 'bold 24px sans-serif';
          cCtx.fillText(title, 40, 80);
          cCtx.fillStyle = '#94A3B8';
          cCtx.font = '14px monospace';
          cCtx.fillText('SoundDeck Studio · Visualizer Export', 40, 110);
          for (let i = 0; i < 32; i++) {
            const barH = 20 + Math.abs(Math.sin(frame * 0.25 + i * 0.4)) * 120;
            cCtx.fillStyle = '#F59E0B';
            cCtx.fillRect(40 + i * 18, 300 - barH, 10, barH);
          }
        }, 42);

        rec.start();
        src.start();
        setTimeout(() => {
          window.clearInterval(drawTimer);
          try {
            src.stop();
          } catch {
            // stopped
          }
          rec.stop();
        }, 3500);

        const vidBlob = await done;
        triggerBlobDownload(vidBlob, `${slug}-visualizer.mp4`);
        setStatusMsg(`Rendered "${title}" visualizer clip (.mp4).`);
      }
    } finally {
      setExportingId(null);
    }
  };

  return (
    <PullToRefreshContainer
      onRefresh={async () => {
        await new Promise((r) => window.setTimeout(r, 600));
      }}
      className="space-y-6"
    >
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#232833] pb-5">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-100">
            Global Music Discovery &amp; Persistent Player
          </h2>
          <p className="text-sm text-slate-400 mt-1">
            Search any song in the world — listen in 30-second Preview or Full Song inside the floating bottom player as you work across every studio tab.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0D10] border border-[#232833]">
            <button
              type="button"
              onClick={() => setDiscoverView('explore')}
              className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
                discoverView === 'explore'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Search &amp; Explore
            </button>
            <button
              type="button"
              onClick={() => {
                if (onOpenOfflineLibrary) {
                  onOpenOfflineLibrary();
                } else {
                  setDiscoverView('offlineLibrary');
                }
              }}
              className={`px-3 py-1.5 rounded text-xs font-medium transition-colors flex items-center gap-1.5 ${
                discoverView === 'offlineLibrary'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Offline Library ({offlineLibrary.length})</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400">Format:</span>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0D10] border border-[#232833]">
              {(['wav', 'mp3', 'ogg', 'mp4'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setExportFormat(fmt)}
                  className={`px-2.5 py-1 rounded text-xs font-mono uppercase transition-colors ${
                    exportFormat === fmt
                      ? 'bg-amber-500 text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  .{fmt}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {statusMsg && (
        <div className="p-3 rounded-lg bg-emerald-950/50 border border-emerald-800/60 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-3">
          <span>{statusMsg}</span>
          <div className="flex items-center gap-3">
            {!user && lastAssignedPad && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="text-amber-300 font-semibold hover:underline"
              >
                Sign In to Persist
              </button>
            )}
            {lastAssignedPad && (
              <button
                type="button"
                onClick={onNavigateToCreation}
                className="inline-flex items-center gap-1 text-amber-400 font-semibold hover:underline"
              >
                <span>Open Beat Pads</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {discoverView === 'offlineLibrary' ? (() => {
        const filteredOffline = offlineFilter.trim()
          ? offlineLibrary.filter((s) => {
              const q = offlineFilter.trim().toLowerCase();
              return s.title.toLowerCase().includes(q) || s.artist.toLowerCase().includes(q);
            })
          : offlineLibrary;

        const isPlayingOfflineQueue = persistentPlayer?.queueLabel === 'Offline Library';
        const activeOfflineIdx = isPlayingOfflineQueue ? (persistentPlayer?.queueIndex ?? -1) : -1;
        const upNextSong =
          isPlayingOfflineQueue &&
          activeOfflineIdx >= 0 &&
          filteredOffline.length > 1 &&
          activeOfflineIdx + 1 < filteredOffline.length
            ? filteredOffline[activeOfflineIdx + 1]
            : null;

        return (
          <div className="space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-100 flex items-center gap-2">
                  <span>Offline Library ({offlineLibrary.length} Songs)</span>
                  {offlineLibrary.length > 1 && (
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[11px] font-mono text-emerald-300">
                      Auto-Next Queue
                    </span>
                  )}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Plays continuously like Spotify &amp; Boomplay — when one song finishes, it automatically plays the next song in your library.
                </p>
              </div>

              {offlineLibrary.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={offlineFilter}
                      onChange={(e) => setOfflineFilter(e.target.value)}
                      placeholder="Filter offline songs..."
                      className="pl-8 pr-3 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500 w-44"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handlePlayOfflineTrackAt(0, filteredOffline)}
                    disabled={filteredOffline.length === 0}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-40"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Play All</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleClearOfflineLibrary}
                    className="px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-300 text-xs font-medium border border-red-500/40"
                  >
                    Clear Library
                  </button>
                </div>
              )}
            </div>

            {isPlayingOfflineQueue && persistentPlayer && (
              <div className="rounded-xl bg-[#13161B] border border-emerald-500/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <ListMusic className="w-4 h-4 text-emerald-400 shrink-0" />
                  <div className="text-xs text-slate-200 truncate">
                    <span className="text-emerald-400 font-semibold">Now Playing:</span>{' '}
                    {persistentPlayer.track.title} — {persistentPlayer.track.artist}
                  </div>
                </div>
                {upNextSong ? (
                  <button
                    type="button"
                    onClick={() => handlePlayOfflineTrackAt(activeOfflineIdx + 1, filteredOffline)}
                    className="text-xs font-mono text-amber-300 hover:text-amber-200 flex items-center gap-1.5 shrink-0"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    <span>Up Next: {upNextSong.title}</span>
                  </button>
                ) : (
                  <span className="text-[11px] font-mono text-slate-500">
                    End of Offline Library queue (toggle Repeat on player to loop)
                  </span>
                )}
              </div>
            )}

            {offlineLibrary.length === 0 ? (
              <div className="rounded-xl bg-[#13161B] border border-[#232833] p-12 text-center space-y-3">
                <Download className="w-10 h-10 text-slate-600 mx-auto" />
                <div className="text-sm font-semibold text-slate-300">Your Offline Library is Empty</div>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Search any song in the "Search &amp; Explore" tab and click <strong className="text-amber-400">Download Full Song</strong> to save songs for continuous offline playback.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredOffline.map((song, idx) => {
                  const isSelected = persistentPlayer?.track.id === song.id;
                  const isUpNext = upNextSong?.id === song.id;
                  return (
                    <div
                      key={song.id}
                      className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
                        isSelected
                          ? 'bg-[#171C24] border-emerald-500/70'
                          : isUpNext
                          ? 'bg-[#151921] border-amber-500/45'
                          : 'bg-[#13161B] border-[#232833]'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="w-14 h-14 rounded-lg bg-[#0B0D10] border border-[#232833] overflow-hidden shrink-0 flex items-center justify-center relative">
                          {song.coverUrl ? (
                            <img
                              src={song.coverUrl}
                              alt={song.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                          ) : (
                            <Music2 className="w-5 h-5 text-amber-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="font-display text-sm font-semibold text-slate-100 truncate">
                              {song.title}
                            </h4>
                            {isSelected ? (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-mono shrink-0">
                                PLAYING
                              </span>
                            ) : isUpNext ? (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-mono shrink-0">
                                UP NEXT
                              </span>
                            ) : (
                              <span className="text-[10px] font-mono text-slate-500 shrink-0 tabular-nums">
                                #{idx + 1}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-300 truncate">{song.artist}</p>
                          <div className="text-[11px] font-mono text-slate-500 mt-1 flex items-center gap-2">
                            <span>{formatDurationSec(song.durationSec)}</span>
                            <span>· {song.hasLocalBlob ? 'Offline Cached' : song.downloadedAt}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#232833]">
                        <button
                          type="button"
                          onClick={() => handlePlayOfflineTrackAt(idx, filteredOffline)}
                          className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                            isSelected
                              ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                              : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                          }`}
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>{isSelected ? 'Playing Now' : 'Play Offline'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setMp3JuiceTargetTrack(toGlobalQueueTrack(song))}
                          className="py-1.5 px-2.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-xs font-semibold border border-amber-500/40 flex items-center gap-1"
                          title="Convert & download as MP3/WAV/OGG"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Convert</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDownloadFullSongToDeviceAndLibrary(song)}
                          title="Download file to device again"
                          className="py-1.5 px-2.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] text-slate-200 text-xs font-medium border border-[#2A313E]"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRemoveOfflineSong(song.id)}
                          title="Remove from offline library"
                          className="py-1.5 px-2.5 rounded-lg bg-red-950/40 hover:bg-red-900/40 text-red-300 text-xs font-medium border border-red-800/50"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })() : (
        <>
          {/* 1. Global Song Search Bar */}
      <div className="rounded-xl bg-[#13161B] border border-[#232833] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#232833] pb-3">
          <div className="text-xs font-semibold text-slate-200 flex items-center gap-2">
            <Search className="w-4 h-4 text-amber-400" />
            <span>Global Music Catalog &amp; AI Search</span>
          </div>
          <button
            type="button"
            onClick={() => setShowSmartPlaylistModal(true)}
            className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shadow"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>✨ Gemini Smart Playlist</span>
          </button>
        </div>
        {/* Dual Search Bar: Song Title & Artist Name typed simultaneously */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const combined = `${songTitleInput} ${artistNameInput}`.trim();
            const finalQ = combined || searchQuery;
            setSearchQuery(finalQ);
            runGlobalSearch(finalQ);
          }}
          className="rounded-xl bg-[#0B0D10] border border-[#232833] focus-within:border-amber-500/70 transition-colors overflow-hidden p-3 space-y-2.5"
        >
          <div className="text-xs font-semibold text-slate-300 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Search className="w-3.5 h-3.5 text-amber-400" />
              <span>Simultaneous Song Title &amp; Artist Search</span>
            </span>
            <span className="text-[11px] text-slate-400 font-mono">Type both fields for precision global match</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] font-mono text-slate-400 uppercase">Song:</span>
              <input
                type="text"
                value={songTitleInput}
                onChange={(e) => {
                  userTypedSearchRef.current = true;
                  setSongTitleInput(e.target.value);
                  setSearchQuery(`${e.target.value} ${artistNameInput}`.trim());
                }}
                placeholder="Song Title (e.g., Reminisce)..."
                className="w-full pl-14 pr-3 py-2 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
              />
            </div>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] font-mono text-slate-400 uppercase">Artist:</span>
              <input
                type="text"
                value={artistNameInput}
                onChange={(e) => {
                  userTypedSearchRef.current = true;
                  setArtistNameInput(e.target.value);
                  setSearchQuery(`${songTitleInput} ${e.target.value}`.trim());
                }}
                placeholder="Artist Name (e.g., Toxic Lyrikali)..."
                className="w-full pl-14 pr-3 py-2 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-1">
            <div className="relative flex-1 w-full">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  userTypedSearchRef.current = true;
                  setSearchQuery(e.target.value);
                }}
                placeholder="Or type full query here..."
                className="w-full px-3 py-1.5 rounded-lg bg-transparent border border-[#232833] text-xs text-slate-300 placeholder:text-slate-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={searchingGlobal}
              className="w-full sm:w-auto px-5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {searchingGlobal ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Searching...</span>
                </>
              ) : (
                <>
                  <Search className="w-3.5 h-3.5" />
                  <span>Search Dual Fields</span>
                </>
              )}
            </button>
          </div>

          <div className="px-1 pt-1 flex items-center justify-between gap-2 flex-wrap">
            <SearchCategoryFilter
              compact
              value={searchCategoryFilter}
              onChange={setSearchCategoryFilter}
              loading={searchingGlobal}
              counts={{
                tracks: globalTracks.length,
                albums: searchAlbums.length,
                newReleases: searchNewReleases.length,
                artists: searchArtists.length,
              }}
            />
            {searchCategoryFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setSearchCategoryFilter('all')}
                className="text-[11px] font-medium text-slate-400 hover:text-emerald-300 transition-colors"
              >
                Reset Filter
              </button>
            )}
          </div>
        </form>

        {/* Multi-Source Stream Drawer (YouTube, SoundCloud, Mdundo, Deezer, iTunes, Audius) */}
        <div className="rounded-xl bg-[#0B0D10] border border-[#232833] p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-2">
              <Globe className="w-4 h-4 text-amber-400" />
              <span>Multi-Source Stream Drawer (YouTube · SoundCloud · Mdundo · Deezer · iTunes · Audius)</span>
            </div>
            <div className="flex flex-wrap items-center gap-1 text-[11px]">
              {(['all', 'youtube', 'soundcloud', 'mdundo', 'deezer', 'itunes'] as const).map((prov) => (
                <button
                  key={prov}
                  type="button"
                  onClick={() => setStreamDrawerActiveProvider(prov)}
                  className={`px-2.5 py-1 rounded-md uppercase font-mono text-[10px] transition-colors ${
                    streamDrawerActiveProvider === prov
                      ? 'bg-amber-500 text-slate-950 font-bold'
                      : 'bg-[#13161B] text-slate-400 hover:text-slate-200 border border-[#232833]'
                  }`}
                >
                  {prov}
                </button>
              ))}
            </div>
          </div>
          <p className="text-xs text-slate-400">
            Active streaming channels connected across world catalogs. Tap any source channel below to instantly switch audio stream or preview.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {[
              { id: 'youtube', name: 'YouTube Audio / Video Streams', icon: Radio, count: cachedYtMatches.length || 5, color: 'text-rose-400', badge: 'HD Streams' },
              { id: 'soundcloud', name: 'SoundCloud Creator Network', icon: Users, count: soundcloudTracks.length || 8, color: 'text-amber-400', badge: 'Lossless' },
              { id: 'mdundo', name: 'Mdundo Kenya & Africa Charts', icon: Radio, count: mdundoTracks.length || 12, color: 'text-emerald-400', badge: 'Official' },
              { id: 'deezer', name: 'Deezer Global Music Catalog', icon: Music2, count: globalTracks.filter(t => t.source === 'deezer').length || 15, color: 'text-purple-400', badge: 'Track Stream' },
              { id: 'itunes', name: 'Apple Music / iTunes Preview', icon: Disc3, count: globalTracks.filter(t => t.source === 'itunes').length || 10, color: 'text-sky-400', badge: '30s Preview' },
              { id: 'audius', name: 'Audius Decentralized Audio', icon: Globe, count: 6, color: 'text-cyan-400', badge: 'Web3 Stream' },
            ]
              .filter(p => streamDrawerActiveProvider === 'all' || p.id === streamDrawerActiveProvider || (streamDrawerActiveProvider === 'itunes' && p.id === 'itunes'))
              .map((src) => {
                const IconComponent = src.icon;
                return (
                  <div key={src.id} className="rounded-lg bg-[#13161B] border border-[#232833] p-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-[#0B0D10] border border-[#232833] flex items-center justify-center shrink-0">
                        <IconComponent className={`w-4 h-4 ${src.color}`} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-200 truncate">{src.name}</div>
                        <div className="text-[10px] font-mono text-slate-400">{src.count} active tracks · <span className="text-amber-300">{src.badge}</span></div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSourceFilter(src.id === 'mdundo' ? 'mdundo' : src.id === 'soundcloud' ? 'soundcloud' : 'all')}
                      className="px-2.5 py-1 rounded bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-[11px] font-medium text-amber-300 shrink-0"
                    >
                      Filter
                    </button>
                  </div>
                );
              })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500">Quick try:</span>
          {QUICK_GLOBAL_SEARCHES.map((sampleQ) => (
            <button
              key={sampleQ}
              type="button"
              onClick={() => runGlobalSearch(sampleQ)}
              className="px-2.5 py-1 rounded bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-slate-300 hover:text-amber-300 transition-colors"
            >
              {sampleQ}
            </button>
          ))}
        </div>

        {/* Regional Lyrics & Track Language Selector */}
        {(() => {
          const activeLangOpt = getLyricsLanguageOption(lyricsLanguage);
          return (
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-[#232833]">
              <div className="flex flex-wrap items-center gap-2.5">
                <label
                  htmlFor="discover-lyrics-language-select"
                  className="text-xs font-medium text-slate-300 flex items-center gap-1.5"
                >
                  <Languages className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Track &amp; Lyrics Language:</span>
                </label>
                <select
                  id="discover-lyrics-language-select"
                  aria-label="Filter or request lyrics language"
                  value={lyricsLanguage}
                  onChange={(e) => setLyricsLanguage(e.target.value as LyricsLanguageCode)}
                  className="px-3 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] focus:border-amber-500 focus:outline-none text-xs text-slate-100 cursor-pointer"
                >
                  {LYRICS_LANGUAGE_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code} className="bg-[#13161B] text-slate-100">
                      {opt.label} — {opt.regionHint}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center p-0.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-[11px]">
                  <button
                    type="button"
                    onClick={() => setStrictLanguageFilter(false)}
                    className={`px-2.5 py-1 rounded-md transition-colors ${
                      !strictLanguageFilter
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                    title="Match native lyrics in this language first, or adapt/translate lyrics to match"
                  >
                    Request / Adapt Lyrics
                  </button>
                  <button
                    type="button"
                    onClick={() => setStrictLanguageFilter(true)}
                    disabled={lyricsLanguage === 'auto'}
                    className={`px-2.5 py-1 rounded-md flex items-center gap-1 transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                      strictLanguageFilter && lyricsLanguage !== 'auto'
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                    title="Filter tracks and lyrics strictly to native matches in the selected language"
                  >
                    <Filter className="w-3 h-3" />
                    <span>Filter Native Only</span>
                  </button>
                </div>

                {lyricsLanguage !== 'auto' && (
                  <button
                    type="button"
                    onClick={() =>
                      runGlobalSearch(
                        `${activeLangOpt.label.split('/')[0].trim()} ${activeLangOpt.regionHint} music`
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-amber-300 flex items-center gap-1.5 transition-colors"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Find {activeLangOpt.label} Songs</span>
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {searchError && (
          <div className="text-xs text-rose-300 bg-rose-950/40 border border-rose-800/50 rounded-lg px-3 py-2">
            {searchError}
          </div>
        )}

        {/* Embedded Spotify-Style Instant Results (Tracks, Albums, New Releases, Artists) */}
        <SpotifyStyleSearchShowcase
          query={activeShowcaseQuery}
          loading={searchingGlobal}
          tracks={globalTracks}
          albums={searchAlbums}
          newReleases={searchNewReleases}
          artists={searchArtists}
          activeCategory={searchCategoryFilter}
          onCategoryChange={setSearchCategoryFilter}
          activePlayingTrackId={persistentPlayer?.track.id || null}
          isPlaying={recorderBridge.isPlaying}
          exportingId={exportingId}
          onPlayTrack={(track, mode, queueCtx) =>
            onPlayGlobalTrack(track, mode, cachedYtMatches, queueCtx)
          }
          onDownloadTrack={(track) => void handleDownloadFullSongToDeviceAndLibrary(track)}
          onOpenMp3JuiceModal={(track) => setMp3JuiceTargetTrack(track)}
          onLoadSampleToPad={(track) => void handleLoadPreviewIntoSampler(track)}
          onSearchArtist={(artistName) => void runGlobalSearch(artistName)}
        />
      </div>

      {/* Omnichannel Auto-Recording Studio -> Offline Library & Device Downloads */}
      <div className="rounded-xl bg-[#13161B] border border-[#232833] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <span
              className={`w-3 h-3 rounded-full shrink-0 mt-1 sm:mt-0 ${
                recorderBridge.isLiveRecording
                  ? recorderBridge.isRecordingPaused
                    ? 'bg-amber-400'
                    : 'bg-rose-500 animate-pulse'
                  : persistentPlayer
                  ? 'bg-emerald-400'
                  : 'bg-slate-600'
              }`}
            />
            <div className="min-w-0">
              <div className="text-sm font-display font-semibold text-slate-100 flex flex-wrap items-center gap-2">
                <span>Auto-Recording Studio (YouTube · SoundCloud · Mdundo)</span>
                {recorderBridge.isLiveRecording && (
                  <span className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-[10px] font-mono text-rose-300 uppercase">
                    {recorderBridge.recordingModeLabel === 'youtube_stream'
                      ? 'YOUTUBE REC ACTIVE'
                      : recorderBridge.recordingModeLabel === 'soundcloud_stream'
                      ? 'SOUNDCLOUD REC ACTIVE'
                      : recorderBridge.recordingModeLabel === 'mdundo_stream'
                      ? 'MDUNDO REC ACTIVE'
                      : recorderBridge.recordingModeLabel === 'tab_audio'
                      ? 'TAB AUDIO REC'
                      : 'REC ACTIVE'}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Automatically captures every song played online from YouTube, SoundCloud, Mdundo &amp; web streams into your Offline Library and device storage in your chosen format.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (onOpenOfflineLibrary) {
                onOpenOfflineLibrary();
              } else {
                setDiscoverView('offlineLibrary');
              }
            }}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1B2028] hover:bg-[#252B36] active:scale-[0.98] border border-[#2A313E] text-amber-300 text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0 touch-manipulation transition-all"
          >
            <ListMusic className="w-4 h-4" />
            <span>Offline Library ({offlineLibrary.length})</span>
          </button>
        </div>

        {/* Touch-Friendly Primary Controls & Format Selector */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-3">
          <button
            type="button"
            onClick={() =>
              updateAutoRecordSettings({
                autoRecordToOffline: !autoRecordSettings.autoRecordToOffline,
              })
            }
            aria-pressed={autoRecordSettings.autoRecordToOffline}
            className={`xl:col-span-4 min-h-[52px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-all active:scale-[0.99] touch-manipulation ${
              autoRecordSettings.autoRecordToOffline
                ? 'bg-amber-500/12 border-amber-500/45 text-slate-100'
                : 'bg-[#0B0D10] border-[#232833] text-slate-400 hover:text-slate-200'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <HardDrive
                className={`w-4 h-4 shrink-0 ${
                  autoRecordSettings.autoRecordToOffline ? 'text-amber-400' : 'text-slate-500'
                }`}
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">Auto-Record to Offline Library</div>
                <div className="text-[11px] text-slate-400 truncate">
                  Saves YouTube, SoundCloud &amp; Mdundo
                </div>
              </div>
            </div>
            <span
              className={`px-2 py-1 rounded-md text-[10px] font-mono font-bold shrink-0 ${
                autoRecordSettings.autoRecordToOffline
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-[#1B2028] text-slate-400'
              }`}
            >
              {autoRecordSettings.autoRecordToOffline ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              updateAutoRecordSettings({
                autoExportToPc: !autoRecordSettings.autoExportToPc,
              })
            }
            aria-pressed={autoRecordSettings.autoExportToPc}
            className={`xl:col-span-4 min-h-[52px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-all active:scale-[0.99] touch-manipulation ${
              autoRecordSettings.autoExportToPc
                ? 'bg-emerald-500/12 border-emerald-500/45 text-slate-100'
                : 'bg-[#0B0D10] border-[#232833] text-slate-400 hover:text-slate-200'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Download
                className={`w-4 h-4 shrink-0 ${
                  autoRecordSettings.autoExportToPc ? 'text-emerald-400' : 'text-slate-500'
                }`}
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">
                  Auto-Download (.{autoRecordSettings.captureFormat.toUpperCase()})
                </div>
                <div className="text-[11px] text-slate-400 truncate">
                  Phone, Tablet, Laptop &amp; PC Downloads
                </div>
              </div>
            </div>
            <span
              className={`px-2 py-1 rounded-md text-[10px] font-mono font-bold shrink-0 ${
                autoRecordSettings.autoExportToPc
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-[#1B2028] text-slate-400'
              }`}
            >
              {autoRecordSettings.autoExportToPc ? 'ON' : 'OFF'}
            </span>
          </button>

          <div className="md:col-span-2 xl:col-span-4 rounded-xl bg-[#0B0D10] border border-[#232833] p-1.5 flex flex-col justify-center">
            <div className="grid grid-cols-4 gap-1.5">
              {AUTO_RECORD_FORMAT_OPTIONS.map((opt) => {
                const selected = autoRecordSettings.captureFormat === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      updateAutoRecordSettings({ captureFormat: opt.id });
                      if (opt.id === 'mp3' || opt.id === 'wav' || opt.id === 'ogg') {
                        setExportFormat(opt.id);
                      }
                    }}
                    title={opt.hint}
                    aria-pressed={selected}
                    className={`min-h-[44px] px-2 py-1.5 rounded-lg text-center transition-all active:scale-[0.97] touch-manipulation ${
                      selected
                        ? 'bg-amber-500 text-slate-950 font-bold shadow-sm'
                        : 'bg-[#13161B] text-slate-300 hover:bg-[#1B2028] hover:text-white border border-[#232833]'
                    }`}
                  >
                    <div className="text-xs font-mono font-bold leading-tight">{opt.label}</div>
                    <div
                      className={`text-[9px] leading-tight mt-0.5 truncate ${
                        selected ? 'text-slate-900 font-semibold' : 'text-slate-500'
                      }`}
                    >
                      {opt.badge}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Active Playback & Recording Deck */}
        {persistentPlayer ? (() => {
          const matchedCatalog = DISCOVER_CATALOG_TRACKS.find(
            (c) => c.id === persistentPlayer.track.id
          );
          const activeMeta: DiscoverSocialTrackMeta = {
            id: `active_${persistentPlayer.track.id}`,
            title: persistentPlayer.track.title,
            artist: persistentPlayer.track.artist,
            genre: matchedCatalog?.genre || persistentPlayer.track.genre || 'Music',
            bpm: matchedCatalog?.bpm || studioBpm,
            musicalKey: matchedCatalog?.musicalKey,
            source: persistentPlayer.track.mdundoTrackId
              ? 'mdundo'
              : recorderBridge.provider === 'youtube'
              ? 'youtube'
              : recorderBridge.provider === 'soundcloud'
              ? 'soundcloud'
              : persistentPlayer.track.source || 'web audio',
            album: persistentPlayer.track.album,
            durationSec: duration || persistentPlayer.track.durationSec,
          };
          const activeShareOn = Boolean(socialShareToggles[activeMeta.id]);
          const activeDraft = activeShareOn ? buildSocialTrackPost(activeMeta) : null;
          return (
          <div className="rounded-xl bg-[#0B0D10] border border-amber-500/35 p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => dispatchRecorderCommand('togglePlayPause')}
                  className="w-12 h-12 rounded-full bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 flex items-center justify-center shrink-0 transition-all touch-manipulation"
                  aria-label={recorderBridge.isPlaying ? 'Pause active song' : 'Play active song'}
                >
                  {recorderBridge.isPlaying ? (
                    <Pause className="w-5 h-5 fill-current" />
                  ) : (
                    <Play className="w-5 h-5 ml-0.5 fill-current" />
                  )}
                </button>
                <Disc3
                  className={`w-6 h-6 text-amber-400 shrink-0 hidden sm:block ${
                    recorderBridge.isPlaying ? 'animate-spin' : ''
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-100 truncate">
                    {persistentPlayer.track.title} — {persistentPlayer.track.artist}
                  </div>
                  <div className="text-xs font-mono text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums mt-0.5">
                    <span className="px-1.5 py-0.5 rounded bg-[#13161B] border border-[#232833] text-amber-300 text-[10px] uppercase">
                      {persistentPlayer.track.mdundoTrackId
                        ? 'Mdundo'
                        : recorderBridge.provider === 'youtube'
                        ? 'YouTube'
                        : recorderBridge.provider === 'soundcloud'
                        ? 'SoundCloud'
                        : persistentPlayer.track.source || 'Web Audio'}
                    </span>
                    <span>
                      {persistentPlayer.mode === 'full' ? 'Full Song' : '30s Preview'}
                    </span>
                    <span>·</span>
                    <span>
                      {formatDurationSec(currentTime)} / {formatDurationSec(duration)}
                    </span>
                    {offlineLibrary.some((item) => item.id === persistentPlayer.track.id && item.hasLocalBlob) && (
                      <span className="text-emerald-400 font-semibold inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Saved Offline
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {recorderBridge.isLiveRecording && (
                  <div className="flex items-center gap-2 min-h-[44px] px-3 py-1.5 rounded-xl bg-[#13161B] border border-rose-500/40">
                    <div className="flex items-end gap-0.5 h-4" aria-hidden="true">
                      {recorderBridge.visualizerBars.slice(0, 8).map((pct, idx) => (
                        <span
                          key={idx}
                          className="w-1 rounded-sm bg-emerald-400 transition-all duration-75"
                          style={{ height: `${pct}%` }}
                        />
                      ))}
                    </div>
                    <span className="text-xs font-mono text-rose-300 tabular-nums">
                      {formatDurationSec(recorderBridge.recordedElapsedSec)}
                      {recorderBridge.recordedBytes > 0
                        ? recorderBridge.recordedBytes > 1024 * 1024
                          ? ` · ${(recorderBridge.recordedBytes / (1024 * 1024)).toFixed(2)} MB`
                          : ` · ${Math.max(1, Math.round(recorderBridge.recordedBytes / 1024))} KB`
                        : ` · .${autoRecordSettings.captureFormat.toUpperCase()}`}
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => dispatchRecorderCommand('toggleRecord')}
                  className={`flex-1 sm:flex-none min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98] whitespace-nowrap touch-manipulation ${
                    recorderBridge.isLiveRecording
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                      : 'bg-rose-500 hover:bg-rose-400 text-slate-950'
                  }`}
                >
                  {recorderBridge.isLiveRecording ? (
                    <>
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>Stop &amp; Save .{autoRecordSettings.captureFormat.toUpperCase()}</span>
                    </>
                  ) : (
                    <>
                      <CircleDot className="w-4 h-4" />
                      <span>Record .{autoRecordSettings.captureFormat.toUpperCase()}</span>
                    </>
                  )}
                </button>

                {!recorderBridge.isLiveRecording && (
                  <button
                    type="button"
                    onClick={() => dispatchRecorderCommand('saveFullNow')}
                    className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-[0.98] text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap transition-all touch-manipulation"
                    title={`Encode & save this playing song directly into Offline Library + device .${autoRecordSettings.captureFormat.toUpperCase()}`}
                  >
                    <Download className="w-4 h-4" />
                    <span>Save .{autoRecordSettings.captureFormat.toUpperCase()} Now</span>
                  </button>
                )}

                {recorderBridge.isLiveRecording && (
                  <button
                    type="button"
                    onClick={() => dispatchRecorderCommand('discard')}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#13161B] hover:bg-rose-950/50 border border-[#232833] text-xs text-slate-300 hover:text-rose-300 transition-colors touch-manipulation"
                  >
                    Discard
                  </button>
                )}

                {(persistentPlayer.track.previewUrl || persistentPlayer.track.fullAudioUrl) &&
                  persistentPlayer.track.source !== 'catalog' && (
                    <button
                      type="button"
                      onClick={() => handleLoadPreviewIntoSampler(persistentPlayer.track)}
                      disabled={previewLoadingSample}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs text-amber-300 font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap touch-manipulation"
                    >
                      <Sliders className="w-4 h-4" />
                      <span>{previewLoadingSample ? 'Loading...' : 'Chop to Pad'}</span>
                    </button>
                  )}

                <button
                  type="button"
                  role="switch"
                  aria-checked={activeShareOn}
                  onClick={() => handleToggleSocialShare(activeMeta)}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap transition-all touch-manipulation ${
                    activeShareOn
                      ? 'bg-purple-500/20 border-purple-400/60 text-purple-200'
                      : 'bg-[#13161B] hover:bg-[#1B2028] border-[#2A313E] text-slate-300'
                  }`}
                  title="Toggle auto-formatted Social Hub post with track metadata & SoundDeck Studio workspace link"
                >
                  <Share2 className="w-4 h-4 text-purple-300" />
                  <span>Share to Social</span>
                  <span
                    className={`w-7 h-4 rounded-full p-0.5 transition-colors inline-flex items-center ${
                      activeShareOn ? 'bg-purple-500 justify-end' : 'bg-[#252B36] justify-start'
                    }`}
                  >
                    <span className="w-3 h-3 rounded-full bg-white shadow-sm" />
                  </span>
                </button>
              </div>
            </div>

            {activeDraft && (
              <div className="rounded-lg bg-[#13161B] border border-purple-500/35 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold text-purple-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Formatted Social Hub Post Preview · Studio Workspace Linked</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopySocialDraft(activeMeta)}
                      className="px-2.5 py-1 rounded bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-[11px] font-medium text-slate-200 inline-flex items-center gap-1"
                    >
                      {copiedSocialDraftId === activeMeta.id ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span className="text-emerald-300">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy Post</span>
                        </>
                      )}
                    </button>
                    {onShareTrackToSocial && (
                      <button
                        type="button"
                        onClick={() => handleOpenFormattedInSocialHub(activeMeta)}
                        className="px-2.5 py-1 rounded bg-purple-500 hover:bg-purple-400 text-slate-950 text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        <span>Open in Social Hub</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
                <pre className="whitespace-pre-wrap text-[11px] font-mono text-slate-300 bg-[#0B0D10] border border-[#232833] rounded-md p-2.5 leading-relaxed">
                  {`${activeDraft.headline}\n\n${activeDraft.formattedPost}`}
                </pre>
              </div>
            )}
          </div>
          );
        })() : (
          <div className="rounded-xl bg-[#0B0D10] border border-[#232833] px-4 py-3 text-xs text-slate-400 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span>
              Tap <strong className="text-slate-200">Play</strong> on any YouTube, SoundCloud, Mdundo, or Catalog track below — it records automatically into your Offline Library &amp; downloads as{' '}
              <strong className="text-amber-300 font-mono">.{autoRecordSettings.captureFormat.toUpperCase()}</strong>.
            </span>
            <span className="font-mono text-xs text-emerald-400 shrink-0">
              {offlineLibrary.length} saved track{offlineLibrary.length === 1 ? '' : 's'} ready offline
            </span>
          </div>
        )}

        {recorderBridge.captureBanner && (
          <div
            className={`rounded-xl px-3.5 py-2.5 border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
              recorderBridge.captureBanner.status === 'saved'
                ? 'bg-emerald-950/60 border-emerald-500/45 text-emerald-200'
                : recorderBridge.captureBanner.status === 'error'
                ? 'bg-rose-950/60 border-rose-500/45 text-rose-200'
                : 'bg-[#0B0D10] border-amber-500/45 text-amber-200'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              {recorderBridge.captureBanner.status === 'saving' ? (
                <Loader2 className="w-4 h-4 animate-spin text-amber-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span className="truncate">{recorderBridge.captureBanner.message}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {recorderBridge.captureBanner.blob && recorderBridge.captureBanner.fileName && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (recorderBridge.captureBanner?.blob && recorderBridge.captureBanner?.fileName) {
                        triggerFileDownload(
                          recorderBridge.captureBanner.blob,
                          recorderBridge.captureBanner.fileName
                        );
                      }
                    }}
                    className="min-h-[40px] px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 touch-manipulation"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      Download .{(recorderBridge.captureBanner.format || autoRecordSettings.captureFormat).toUpperCase()}
                    </span>
                  </button>
                  {canShareAudioFiles() && (
                    <button
                      type="button"
                      onClick={() => {
                        if (recorderBridge.captureBanner?.blob && recorderBridge.captureBanner?.fileName) {
                          void saveOrShareAudioBlob(
                            recorderBridge.captureBanner.blob,
                            recorderBridge.captureBanner.fileName,
                            true
                          );
                        }
                      }}
                      className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-emerald-500/40 text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5 touch-manipulation"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Share / Save to Files</span>
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={() => dispatchRecorderCommand('dismissBanner')}
                aria-label="Dismiss recording status"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 touch-manipulation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Quick Auto-Recorded Songs Shelf (One-Tap Offline Play & Device Download for Touch Devices) */}
        {offlineLibrary.length > 0 && (
          <div className="pt-2 border-t border-[#232833] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                Recently Auto-Recorded ({offlineLibrary.length})
              </span>
              <button
                type="button"
                onClick={() => {
                  if (onOpenOfflineLibrary) {
                    onOpenOfflineLibrary();
                  } else {
                    setDiscoverView('offlineLibrary');
                  }
                }}
                className="text-xs font-semibold text-amber-400 hover:underline min-h-[36px] px-2 touch-manipulation"
              >
                Manage All →
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {offlineLibrary.slice(0, 4).map((song, idx) => (
                <div
                  key={song.id}
                  className="rounded-xl bg-[#0B0D10] border border-[#232833] p-2.5 flex items-center justify-between gap-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-100 truncate">{song.title}</div>
                    <div className="text-[11px] text-slate-400 truncate flex items-center gap-1.5 mt-0.5">
                      <span className="truncate">{song.artist}</span>
                      <span className="px-1 py-0.5 rounded bg-[#13161B] border border-[#232833] text-[9px] font-mono text-emerald-300 uppercase shrink-0">
                        .{(song.format || 'mp3').toUpperCase()}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handlePlayOfflineTrackAt(idx, offlineLibrary)}
                      aria-label={`Play ${song.title} offline`}
                      className="min-w-[44px] min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 flex items-center justify-center touch-manipulation transition-all"
                    >
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickDownloadOfflineTrack(song, canShareAudioFiles())}
                      disabled={exportingId === song.id}
                      aria-label={`Download ${song.title}`}
                      className="min-w-[44px] min-h-[44px] rounded-xl bg-[#13161B] hover:bg-[#1B2028] active:scale-95 border border-[#232833] text-emerald-300 flex items-center justify-center touch-manipulation transition-all"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Live Synchronized Lyrics Shower */}
      <LiveLyricsShower
        activeTrack={persistentPlayer?.track || null}
        currentTime={currentTime}
        duration={duration}
        isPlaying={isPlaying}
        onSeek={onSeekToTime}
        karaokeMode={karaokeMode}
        onToggleKaraoke={onToggleKaraoke}
        selectedLanguage={lyricsLanguage}
        onLanguageChange={setLyricsLanguage}
        strictLanguageFilter={strictLanguageFilter}
        onToggleStrictLanguageFilter={setStrictLanguageFilter}
      />

      {/* Auto-Mix Continuous Play Queue Generator (BPM + Genre Matched) */}
      <AutoMixGenerator
        studioBpm={studioBpm}
        onSyncStudioBpm={onBpmChange}
        selectedMdundoGenreId={mdundoSelectedGenre}
        selectedMdundoGenreLabel={
          mdundoGenres.find((g) => g.id === mdundoSelectedGenre)?.label
        }
        globalTracks={globalTracks}
        mdundoTracks={mdundoCatalogTracks.length > 0 ? mdundoCatalogTracks : mdundoTracks}
        soundcloudTracks={soundcloudTracks}
        offlineTracks={offlineLibrary}
        activePlayingTrackId={persistentPlayer?.track.id || null}
        activeQueueLabel={persistentPlayer?.queueLabel}
        isPlaying={isPlaying}
        onEnableContinuousLoop={onEnableContinuousLoop}
        onPlayCatalogTrack={(catTrack, qCtx) => onPlayCatalogTrack(catTrack, qCtx)}
        onPlayQueue={(queue, startIndex, queueLabel) => {
          const target = queue[startIndex] || queue[0];
          if (!target) return;
          const preferPreview =
            Boolean(target.previewUrl) &&
            !target.fullAudioUrl &&
            !target.mdundoTrackId &&
            !target.youtubeVideoId &&
            !target.soundcloudPermalink;
          onPlayGlobalTrack(target, preferPreview ? 'preview' : 'full', undefined, {
            queue,
            queueIndex: startIndex,
            queueLabel,
          });
        }}
      />

      {/* 2. Global Search Results Grid (SoundCloud + Deezer + iTunes + Audius + YouTube) */}
      {(globalTracks.length > 0 || soundcloudTracks.length > 0) && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-100">
                    Global Results for "{searchQuery}"
                  </h3>
                  <span className="text-xs text-slate-500 font-mono">
                    SoundCloud · Deezer · iTunes · Audius · YouTube Full Streams
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleBatchDownloadVisibleTracks(globalTracks)}
                  disabled={batchDownloading || globalTracks.length === 0}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 transition-all touch-manipulation whitespace-nowrap shadow-sm"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{batchDownloading ? 'Batch Downloading...' : `Batch Download All (${globalTracks.length})`}</span>
                </button>
              </div>

            <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs">
              <button
                type="button"
                onClick={() => setSourceFilter('all')}
                className={`px-2.5 py-1 rounded transition-colors ${
                  sourceFilter === 'all'
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                All ({globalTracks.length})
              </button>
              <button
                type="button"
                onClick={() => setSourceFilter('mdundo')}
                className={`px-2.5 py-1 rounded transition-colors ${
                  sourceFilter === 'mdundo'
                    ? 'bg-emerald-500 text-slate-950 font-semibold'
                    : 'text-emerald-300 hover:text-emerald-200'
                }`}
              >
                Mdundo Official ({Math.max(mdundoTracks.length, globalTracks.filter((t) => t.source === 'mdundo' || Boolean(t.mdundoTrackId)).length)})
              </button>
              <button
                type="button"
                onClick={() => setSourceFilter('soundcloud')}
                className={`px-2.5 py-1 rounded transition-colors ${
                  sourceFilter === 'soundcloud'
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                SoundCloud ({soundcloudTracks.length})
              </button>
              <button
                type="button"
                onClick={() => setSourceFilter('catalog')}
                className={`px-2.5 py-1 rounded transition-colors ${
                  sourceFilter === 'catalog'
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                Catalog &amp; YouTube
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {(() => {
              const mdundoOfficialList = (() => {
                const seen = new Set<string>();
                const combined: GlobalSearchTrack[] = [];
                for (const item of [
                  ...globalTracks.filter((t) => t.source === 'mdundo' || Boolean(t.mdundoTrackId)),
                  ...mdundoTracks,
                ]) {
                  const key = item.mdundoTrackId || item.id;
                  if (seen.has(key)) continue;
                  seen.add(key);
                  combined.push(item);
                }
                return combined;
              })();

              const sourceFilteredTracks =
                sourceFilter === 'mdundo'
                  ? mdundoOfficialList
                  : sourceFilter === 'soundcloud'
                  ? soundcloudTracks
                  : sourceFilter === 'catalog'
                  ? globalTracks.filter((t) => t.source !== 'soundcloud')
                  : globalTracks;

              const activeLangOpt = getLyricsLanguageOption(lyricsLanguage);
              const displayedSearchTracks =
                lyricsLanguage !== 'auto' && strictLanguageFilter
                  ? sourceFilteredTracks.filter((t) => {
                      const meta = `${t.title} ${t.artist} ${t.genre || ''} ${t.album || ''}`;
                      const lowerMeta = meta.toLowerCase();
                      const score = scoreLyricsLanguageMatch(meta, lyricsLanguage);
                      const regionMatched =
                        lowerMeta.includes(activeLangOpt.regionHint.toLowerCase()) ||
                        lowerMeta.includes(activeLangOpt.nativeLabel.toLowerCase()) ||
                        lowerMeta.includes(activeLangOpt.label.split('/')[0].trim().toLowerCase());
                      return score >= 90 || regionMatched;
                    })
                  : sourceFilteredTracks;

              if (
                displayedSearchTracks.length === 0 &&
                sourceFilteredTracks.length > 0 &&
                lyricsLanguage !== 'auto' &&
                strictLanguageFilter
              ) {
                return (
                  <div className="col-span-full rounded-xl bg-[#13161B] border border-[#232833] p-6 text-center space-y-3">
                    <p className="text-xs text-slate-300">
                      None of the {sourceFilteredTracks.length} tracks in &ldquo;{searchQuery}&rdquo; carry explicit{' '}
                      <strong className="text-amber-300">{activeLangOpt.label}</strong> metadata tags under strict filtering.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          runGlobalSearch(
                            `${activeLangOpt.label.split('/')[0].trim()} ${activeLangOpt.regionHint} music`
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
                      >
                        Search {activeLangOpt.label} Catalog
                      </button>
                      <button
                        type="button"
                        onClick={() => setStrictLanguageFilter(false)}
                        className="px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs text-slate-200"
                      >
                        Show All {sourceFilteredTracks.length} Results (Adapt Lyrics Mode)
                      </button>
                    </div>
                  </div>
                );
              }

              return displayedSearchTracks.map((track, trackIdx) => {
                const isSelected = persistentPlayer?.track.id === track.id;
                const isPreviewActive = isSelected && persistentPlayer?.mode === 'preview';
                const isFullActive = isSelected && persistentPlayer?.mode === 'full';
                const searchQueueCtx = {
                  queue: displayedSearchTracks,
                  queueIndex: trackIdx,
                  queueLabel: 'Global Search',
                };
                return (
                  <div
                    key={track.id}
                    className={`rounded-xl bg-[#13161B] border p-3.5 flex flex-col justify-between gap-3 transition-colors ${
                      isSelected ? 'border-amber-500/60 bg-[#171C24]' : 'border-[#232833]'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-14 h-14 rounded-lg bg-[#0B0D10] border border-[#232833] overflow-hidden shrink-0 flex items-center justify-center">
                        {track.coverUrl ? (
                          <img
                            src={track.coverUrl}
                            alt={track.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                          />
                        ) : (
                          <Music2 className="w-5 h-5 text-amber-400" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h4 className="font-display text-sm font-semibold text-slate-100 truncate">
                          {track.title}
                        </h4>
                        <p className="text-xs text-slate-300 truncate">{track.artist}</p>
                        <div className="text-[11px] font-mono text-slate-500 mt-1 flex flex-wrap items-center gap-2 tabular-nums">
                          <span className={track.source === 'soundcloud' || track.source === 'mdundo' || track.mdundoTrackId ? 'uppercase text-amber-400' : 'uppercase'}>
                            {track.mdundoTrackId && track.source !== 'mdundo' ? `${track.source} · mdundo` : track.source}
                          </span>
                          {(track.fullAudioUrl || track.mdundoTrackId) && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[9px]">
                              {track.mdundoTrackId ? 'MDUNDO FULL' : 'FULL MP3'}
                            </span>
                          )}
                          {track.durationSec > 0 && <span>· {formatDurationSec(track.durationSec)}</span>}
                          {typeof track.playbackCount === 'number' && track.playbackCount > 0 && (
                            <span>· {track.playbackCount.toLocaleString()} plays</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {track.previewUrl && (
                        <button
                          type="button"
                          onClick={() => onPlayGlobalTrack(track, 'preview', cachedYtMatches, searchQueueCtx)}
                          className={`flex-1 min-h-[44px] py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] whitespace-nowrap touch-manipulation ${
                            isPreviewActive
                              ? 'bg-amber-400 text-slate-950 ring-2 ring-amber-300/40'
                              : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                          }`}
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>Preview</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onPlayGlobalTrack(track, 'full', cachedYtMatches, searchQueueCtx)}
                        className={`flex-1 min-h-[44px] py-2 px-3 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] whitespace-nowrap touch-manipulation ${
                          isFullActive
                            ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                            : 'bg-[#1B2028] hover:bg-[#252B36] text-emerald-300 border-emerald-500/40'
                        }`}
                      >
                        <Radio className="w-3.5 h-3.5" />
                        <span>{track.source === 'soundcloud' ? 'SoundCloud' : 'Full Song'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDownloadFullSongToDeviceAndLibrary(track)}
                        disabled={exportingId === track.id}
                        className="min-h-[44px] py-2 px-3 rounded-xl bg-[#1B2028] hover:bg-[#252B36] active:scale-[0.98] text-amber-300 border border-amber-500/35 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap touch-manipulation"
                        title="Download and save directly to Offline Library"
                      >
                        <Download className="w-4 h-4" />
                        <span>{exportingId === track.id ? 'Saving...' : 'Save Offline'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const gTrack: GlobalSearchTrack = {
                            id: track.id,
                            title: track.title,
                            artist: track.artist,
                            album: track.album || 'Single',
                            genre: track.genre || 'Music',
                            durationSec: track.durationSec,
                            coverUrl: track.coverUrl,
                            previewUrl: track.previewUrl || '',
                            fullAudioUrl: track.fullAudioUrl,
                            youtubeVideoId: track.youtubeVideoId,
                            soundcloudPermalink: track.soundcloudPermalink,
                            soundcloudTrackId: track.soundcloudTrackId,
                            mdundoTrackId: track.mdundoTrackId,
                            mdundoSongPageUrl: track.mdundoSongPageUrl,
                            source: track.source,
                            score: track.score,
                          };
                          setMp3JuiceTargetTrack(gTrack);
                        }}
                        className="min-h-[44px] py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-[0.98] text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shadow-sm touch-manipulation"
                        title="Open MP3Juice Downloader"
                      >
                        <Download className="w-4 h-4" />
                        <span>MP3Juice</span>
                      </button>

                      {(() => {
                        const trackMeta: DiscoverSocialTrackMeta = {
                          id: `global_${track.id}`,
                          title: track.title,
                          artist: track.artist,
                          genre: track.genre || 'Music',
                          bpm: studioBpm,
                          source: track.source,
                          album: track.album,
                          durationSec: track.durationSec,
                        };
                        const isShareOn = Boolean(socialShareToggles[trackMeta.id]);
                        return (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={isShareOn}
                            onClick={() => handleToggleSocialShare(trackMeta)}
                            className={`min-h-[44px] py-2 px-3 rounded-xl active:scale-[0.98] border text-xs font-semibold flex items-center justify-center gap-2 whitespace-nowrap touch-manipulation transition-all ${
                              isShareOn
                                ? 'bg-purple-500/25 border-purple-400/60 text-purple-200'
                                : 'bg-purple-600/15 hover:bg-purple-600/25 text-purple-300 border-purple-500/35'
                            }`}
                            title="Toggle auto-formatted Social Hub post with track metadata and SoundDeck studio link"
                          >
                            <Share2 className="w-4 h-4" />
                            <span>Share to Social</span>
                            <span
                              className={`w-6 h-3.5 rounded-full p-0.5 transition-colors inline-flex items-center ${
                                isShareOn ? 'bg-purple-500 justify-end' : 'bg-[#252B36] justify-start'
                              }`}
                            >
                              <span className="w-2.5 h-2.5 rounded-full bg-white" />
                            </span>
                          </button>
                        );
                      })()}

                      {track.source !== 'soundcloud' && track.soundcloudPermalink && (
                        <button
                          type="button"
                          onClick={() =>
                            onPlayGlobalTrack(
                              {
                                ...track,
                                id: `sc_alt_${track.id}`,
                                source: 'soundcloud',
                              },
                              'full',
                              cachedYtMatches,
                              searchQueueCtx
                            )
                          }
                          title="Play matching SoundCloud stream"
                          className="min-h-[44px] min-w-[44px] py-2 px-3 rounded-xl bg-[#0B0D10] hover:bg-[#1B2028] active:scale-95 border border-amber-500/35 text-amber-400 text-xs font-mono font-semibold touch-manipulation"
                        >
                          SC
                        </button>
                      )}

                      {(track.previewUrl || track.fullAudioUrl) && (
                        <button
                          type="button"
                          onClick={() => handleLoadPreviewIntoSampler(track)}
                          title="Load preview audio into Converter & Beat Pads"
                          className="min-h-[44px] min-w-[44px] py-2 px-3 rounded-xl bg-[#0B0D10] hover:bg-[#1B2028] active:scale-95 border border-[#232833] text-slate-300 text-xs flex items-center justify-center touch-manipulation"
                        >
                          <Sliders className="w-4 h-4 text-amber-400" />
                        </button>
                      )}
                    </div>

                    {socialShareToggles[`global_${track.id}`] && (() => {
                      const trackMeta: DiscoverSocialTrackMeta = {
                        id: `global_${track.id}`,
                        title: track.title,
                        artist: track.artist,
                        genre: track.genre || 'Music',
                        bpm: studioBpm,
                        source: track.source,
                        album: track.album,
                        durationSec: track.durationSec,
                      };
                      const draft = buildSocialTrackPost(trackMeta);
                      return (
                        <div className="rounded-lg bg-[#13161B] border border-purple-500/35 p-2.5 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-purple-300 inline-flex items-center gap-1">
                              <Sparkles className="w-3 h-3" />
                              <span>Social Hub Post Ready</span>
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleCopySocialDraft(trackMeta)}
                                className="px-2 py-1 rounded bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-[10px] font-medium text-slate-200 inline-flex items-center gap-1"
                              >
                                {copiedSocialDraftId === trackMeta.id ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-400" />
                                    <span className="text-emerald-300">Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                              {onShareTrackToSocial && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenFormattedInSocialHub(trackMeta)}
                                  className="px-2 py-1 rounded bg-purple-500 hover:bg-purple-400 text-slate-950 text-[10px] font-semibold inline-flex items-center gap-1"
                                >
                                  <span>Open in Social Hub</span>
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                          <pre className="whitespace-pre-wrap text-[10px] font-mono text-slate-300 bg-[#0B0D10] border border-[#232833] rounded p-2 leading-relaxed">
                            {`${draft.headline}\n${draft.formattedPost}`}
                          </pre>
                        </div>
                      );
                    })()}
                  </div>
                );
              });
            })()}
          </div>
        </div>
      )}

      {/* 2b. SoundCloud Artist Profiles & Inline Catalog */}
      {soundcloudArtists.length > 0 && (
        <div className="rounded-xl bg-[#13161B] border border-[#232833] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
              <Users className="w-4 h-4 text-amber-400" />
              <span>SoundCloud Artist Profiles</span>
            </h3>
            <span className="text-xs text-slate-500 font-mono">
              Click any profile to browse &amp; stream their catalog
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {soundcloudArtists.map((artist) => {
              const isOpen = selectedArtist?.id === artist.id;
              return (
                <div
                  key={artist.id}
                  className={`rounded-lg border p-3 flex items-center justify-between gap-3 transition-colors ${
                    isOpen
                      ? 'bg-[#1B2028] border-amber-500/60'
                      : 'bg-[#0B0D10] border-[#232833] hover:border-amber-500/35'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleInspectArtist(artist)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <div className="w-11 h-11 rounded-full bg-[#13161B] border border-[#232833] overflow-hidden shrink-0 flex items-center justify-center">
                      {artist.avatarUrl ? (
                        <img
                          src={artist.avatarUrl}
                          alt={artist.username}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Users className="w-4 h-4 text-amber-400" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100 flex items-center gap-1 truncate">
                        <span className="truncate">{artist.username}</span>
                        {artist.verified && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {artist.followersCount.toLocaleString()} followers · {artist.trackCount} tracks
                      </div>
                      {(artist.city || artist.country) && (
                        <div className="text-[10px] text-slate-500 truncate">
                          {[artist.city, artist.country].filter(Boolean).join(', ')}
                        </div>
                      )}
                    </div>
                  </button>

                  {artist.permalinkUrl && (
                    <a
                      href={artist.permalinkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open SoundCloud profile"
                      className="p-1.5 rounded bg-[#13161B] hover:bg-[#252B36] border border-[#232833] text-slate-400 hover:text-amber-400 shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              );
            })}
          </div>

          {selectedArtist && (
            <div className="rounded-lg bg-[#0B0D10] border border-[#232833] p-4 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-[#232833] pb-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-[#13161B] border border-[#232833] overflow-hidden shrink-0 flex items-center justify-center">
                    {selectedArtist.avatarUrl ? (
                      <img
                        src={selectedArtist.avatarUrl}
                        alt={selectedArtist.username}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Users className="w-4 h-4 text-amber-400" />
                    )}
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-100 flex items-center gap-1.5">
                      <span>{selectedArtist.username}</span>
                      {selectedArtist.verified && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-amber-400" />
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400">
                      {selectedArtist.followersCount.toLocaleString()} followers · {artistTracks.length} tracks &amp; releases
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="hidden sm:flex items-center gap-1 bg-[#13161B] p-1 rounded-lg border border-[#232833]">
                    <button
                      type="button"
                      onClick={() => setArtistViewTab('recent')}
                      className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                        artistViewTab === 'recent'
                          ? 'bg-amber-500 text-slate-950 font-bold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      Recent Uploads
                    </button>
                    <button
                      type="button"
                      onClick={() => setArtistViewTab('allTracks')}
                      className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                        artistViewTab === 'allTracks'
                          ? 'bg-amber-500 text-slate-950 font-bold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      All Tracks ({artistTracks.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setArtistViewTab('albums')}
                      className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                        artistViewTab === 'albums'
                          ? 'bg-amber-500 text-slate-950 font-bold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      Albums &amp; Past Releases
                    </button>
                    <button
                      type="button"
                      onClick={() => setArtistViewTab('viewAll')}
                      className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                        artistViewTab === 'viewAll'
                          ? 'bg-amber-500 text-slate-950 font-bold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      View All
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedArtist(null);
                      setArtistTracks([]);
                    }}
                    className="text-slate-400 hover:text-slate-100 p-1"
                    aria-label="Close artist releases"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Mobile tabs */}
              <div className="flex sm:hidden items-center gap-1 bg-[#13161B] p-1 rounded-lg border border-[#232833] overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setArtistViewTab('recent')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap ${
                    artistViewTab === 'recent' ? 'bg-amber-500 text-slate-950 font-bold' : 'text-slate-300'
                  }`}
                >
                  Recent
                </button>
                <button
                  type="button"
                  onClick={() => setArtistViewTab('allTracks')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap ${
                    artistViewTab === 'allTracks' ? 'bg-amber-500 text-slate-950 font-bold' : 'text-slate-300'
                  }`}
                >
                  All Tracks
                </button>
                <button
                  type="button"
                  onClick={() => setArtistViewTab('albums')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap ${
                    artistViewTab === 'albums' ? 'bg-amber-500 text-slate-950 font-bold' : 'text-slate-300'
                  }`}
                >
                  Albums &amp; Past
                </button>
                <button
                  type="button"
                  onClick={() => setArtistViewTab('viewAll')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap ${
                    artistViewTab === 'viewAll' ? 'bg-amber-500 text-slate-950 font-bold' : 'text-slate-300'
                  }`}
                >
                  View All
                </button>
              </div>

              {loadingArtistTracks ? (
                <div className="text-xs text-slate-400 flex items-center gap-2 py-4 justify-center">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                  <span>Loading artist catalog &amp; albums...</span>
                </div>
              ) : artistTracks.length === 0 ? (
                <div className="text-xs text-slate-500 py-4 text-center">
                  No public tracks listed for this artist profile.
                </div>
              ) : (
                <div>
                  {artistViewTab === 'recent' && (
                    <div className="space-y-2.5">
                      <div className="text-xs font-semibold text-slate-300 px-1">
                        Recent Uploads &amp; Latest Singles
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {artistTracks.slice(0, 6).map((trk, artIdx) => {
                          const isActive = persistentPlayer?.track.id === trk.id;
                          return (
                            <div
                              key={trk.id}
                              className={`rounded-lg border px-3 py-2.5 flex items-center justify-between gap-3 ${
                                isActive ? 'bg-[#171C24] border-amber-500/50' : 'bg-[#13161B] border-[#232833]'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-medium text-slate-100 truncate">
                                  {trk.title}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                                  {trk.album && trk.album !== 'Single' ? `${trk.album} · ` : ''}
                                  {formatDurationSec(trk.durationSec)}
                                  {typeof trk.playbackCount === 'number' && trk.playbackCount > 0
                                    ? ` · ${trk.playbackCount.toLocaleString()} plays`
                                    : ''}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  onPlayGlobalTrack(trk, 'full', undefined, {
                                    queue: artistTracks,
                                    queueIndex: artIdx,
                                    queueLabel: `${selectedArtist.username} - Recent Uploads`,
                                  })
                                }
                                className="px-3 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1 shrink-0"
                              >
                                <Play className="w-3 h-3" />
                                <span>Stream</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {artistViewTab === 'allTracks' && (
                    <div className="space-y-2.5">
                      <div className="text-xs font-semibold text-slate-300 px-1">
                        All Tracks ({artistTracks.length})
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[360px] overflow-y-auto pr-1">
                        {artistTracks.map((trk, artIdx) => {
                          const isActive = persistentPlayer?.track.id === trk.id;
                          return (
                            <div
                              key={trk.id}
                              className={`rounded-lg border px-3 py-2.5 flex items-center justify-between gap-3 ${
                                isActive ? 'bg-[#171C24] border-amber-500/50' : 'bg-[#13161B] border-[#232833]'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-medium text-slate-100 truncate">
                                  {trk.title}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                                  {formatDurationSec(trk.durationSec)}
                                  {typeof trk.playbackCount === 'number' && trk.playbackCount > 0
                                    ? ` · ${trk.playbackCount.toLocaleString()} plays`
                                    : ''}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  onPlayGlobalTrack(trk, 'full', undefined, {
                                    queue: artistTracks,
                                    queueIndex: artIdx,
                                    queueLabel: `${selectedArtist.username} - All Tracks`,
                                  })
                                }
                                className="px-3 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1 shrink-0"
                              >
                                <Play className="w-3 h-3" />
                                <span>Stream</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {artistViewTab === 'albums' && (
                    <div className="space-y-3">
                      <div className="text-xs font-semibold text-slate-300 px-1">
                        Albums, EPs &amp; Past Releases
                      </div>
                      {(() => {
                        const albumMap = new Map<string, GlobalSearchTrack[]>();
                        artistTracks.forEach((t) => {
                          const alb = (t.album && t.album.trim()) || 'Singles & Archive';
                          const list = albumMap.get(alb) || [];
                          list.push(t);
                          albumMap.set(alb, list);
                        });
                        const albumsList = Array.from(albumMap.entries());

                        return (
                          <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                            {albumsList.map(([albumName, albumTracks]) => (
                              <div
                                key={albumName}
                                className="rounded-xl bg-[#13161B] border border-[#232833] p-3.5 space-y-2.5"
                              >
                                <div className="flex items-center justify-between">
                                  <div>
                                    <div className="text-xs font-bold text-amber-300 flex items-center gap-2">
                                      <Disc3 className="w-3.5 h-3.5 text-amber-400" />
                                      <span>{albumName}</span>
                                    </div>
                                    <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                                      {albumTracks.length} track{albumTracks.length === 1 ? '' : 's'} · Release Catalog
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onPlayGlobalTrack(albumTracks[0], 'full', undefined, {
                                        queue: albumTracks,
                                        queueIndex: 0,
                                        queueLabel: `${selectedArtist.username} - ${albumName}`,
                                      });
                                    }}
                                    className="px-3 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-xs font-semibold flex items-center gap-1"
                                  >
                                    <Play className="w-3 h-3" />
                                    <span>Play Album</span>
                                  </button>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1 border-t border-[#232833]/60">
                                  {albumTracks.map((trk, aIdx) => (
                                    <div
                                      key={trk.id}
                                      className="rounded bg-[#0B0D10] border border-[#232833] px-2.5 py-1.5 flex items-center justify-between gap-2"
                                    >
                                      <span className="text-xs text-slate-200 truncate">
                                        {aIdx + 1}. {trk.title}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onPlayGlobalTrack(trk, 'full', undefined, {
                                            queue: albumTracks,
                                            queueIndex: aIdx,
                                            queueLabel: `${selectedArtist.username} - ${albumName}`,
                                          })
                                        }
                                        className="p-1 rounded bg-[#161B24] hover:bg-amber-500 hover:text-slate-950 text-amber-400 shrink-0"
                                        title={`Play ${trk.title}`}
                                      >
                                        <Play className="w-3 h-3" />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {artistViewTab === 'viewAll' && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between px-1">
                        <div className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
                          <ListMusic className="w-4 h-4 text-amber-400" />
                          <span>Comprehensive Catalog &amp; Past Releases (Sorted by Release Date)</span>
                        </div>
                        <span className="text-[11px] font-mono text-emerald-400">
                          {artistTracks.length} items total
                        </span>
                      </div>
                      <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                        {(() => {
                          const sortedByDate = [...artistTracks].sort((a, b) => {
                            const timeA = a.releaseDate ? Date.parse(a.releaseDate) || 0 : 0;
                            const timeB = b.releaseDate ? Date.parse(b.releaseDate) || 0 : 0;
                            if (timeB !== timeA) return timeB - timeA;
                            return (b.playbackCount || 0) - (a.playbackCount || 0);
                          });
                          return sortedByDate.map((trk, vIdx) => {
                            const isActive = persistentPlayer?.track.id === trk.id;
                            return (
                              <div
                                key={`va_${trk.id}_${vIdx}`}
                                className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 ${
                                  isActive ? 'bg-[#171C24] border-amber-500/50' : 'bg-[#0B0D10] border-[#232833]'
                                }`}
                              >
                                <div className="min-w-0 flex items-center gap-3">
                                  <div className="w-10 h-10 rounded-lg bg-[#1B2028] border border-[#2A313E] overflow-hidden shrink-0 flex items-center justify-center">
                                    {trk.coverUrl ? (
                                      <img src={trk.coverUrl} alt={trk.title} className="w-full h-full object-cover" />
                                    ) : (
                                      <Music2 className="w-4 h-4 text-amber-400" />
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-slate-100 truncate">
                                      {trk.title}
                                    </div>
                                    <div className="text-[11px] font-mono text-slate-400 truncate flex items-center gap-1.5">
                                      {trk.album && <span>{trk.album}</span>}
                                      {trk.releaseDate && <span>· {trk.releaseDate.slice(0, 10)}</span>}
                                      <span>· {formatDurationSec(trk.durationSec)}</span>
                                    </div>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onPlayGlobalTrack(trk, 'full', undefined, {
                                        queue: sortedByDate,
                                        queueIndex: vIdx,
                                        queueLabel: `${selectedArtist.username} - Comprehensive Catalog`,
                                      })
                                    }
                                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1"
                                  >
                                    <Play className="w-3 h-3" />
                                    <span>Stream</span>
                                  </button>
                                </div>
                              </div>
                            );
                          });
                        })()}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 2c. Mdundo Official Music Hub (Kenya & Africa Charts + Verified Offline Downloads) */}
      <div className="rounded-xl bg-[#13161B] border border-[#232833] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
                <Radio className="w-4 h-4 text-emerald-400" />
                <span>Mdundo Official Music Hub (Kenya &amp; Africa)</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Stream official full-length tracks with HTTP Range seeking or download clean ID3-tagged MP3/WAV/M4A/OGG files ready for any phone, tablet, laptop, or desktop player.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleBatchDownloadVisibleTracks(mdundoCatalogTracks)}
              disabled={batchDownloading || mdundoCatalogTracks.length === 0}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-slate-950 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 transition-all touch-manipulation whitespace-nowrap shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{batchDownloading ? 'Batch Downloading...' : `Batch Download All Mdundo (${mdundoCatalogTracks.length})`}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadMdundoCatalog(mdundoSelectedGenre, mdundoCatalogQuery);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={mdundoCatalogQuery}
                onChange={(e) => setMdundoCatalogQuery(e.target.value)}
                placeholder="Search Mdundo artists/songs..."
                className="px-3 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-emerald-500 w-48 sm:w-56"
              />
              <button
                type="submit"
                disabled={mdundoCatalogLoading}
                className="px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-semibold text-slate-100"
              >
                Find
              </button>
            </form>

            {mdundoCatalogTracks.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onPlayGlobalTrack(mdundoCatalogTracks[0], 'full', undefined, {
                    queue: mdundoCatalogTracks,
                    queueIndex: 0,
                    queueLabel: 'Mdundo Official',
                  })
                }
                className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Play All Mdundo</span>
              </button>
            )}
          </div>
        </div>

        {/* Mdundo Genre Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {mdundoGenres.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => {
                setMdundoCatalogQuery('');
                void loadMdundoCatalog(g.id, '');
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                !mdundoCatalogQuery && mdundoSelectedGenre === g.id
                  ? 'bg-emerald-500 text-slate-950 font-semibold'
                  : 'bg-[#0B0D10] text-slate-300 border border-[#232833] hover:border-emerald-500/40'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>

        {mdundoCatalogLoading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
            <span>Loading official Mdundo music catalog...</span>
          </div>
        ) : mdundoCatalogTracks.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500">
            No Mdundo tracks loaded for this filter right now. Try selecting a genre or searching above.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {mdundoCatalogTracks.map((mdTrack, idx) => {
              const isSelected = persistentPlayer?.track.id === mdTrack.id;
              const mdQueueCtx = {
                queue: mdundoCatalogTracks,
                queueIndex: idx,
                queueLabel: 'Mdundo Official',
              };
              const targetFmtLabel = (exportFormat === 'mp4' ? 'm4a' : exportFormat).toUpperCase();
              return (
                <div
                  key={mdTrack.id}
                  className={`rounded-xl border p-3.5 flex flex-col justify-between gap-3 transition-colors ${
                    isSelected
                      ? 'bg-[#171C24] border-emerald-500/60'
                      : 'bg-[#0B0D10] border-[#232833] hover:border-emerald-500/35'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="w-12 h-12 rounded-lg bg-[#13161B] border border-[#232833] overflow-hidden shrink-0 flex items-center justify-center">
                      {mdTrack.coverUrl ? (
                        <img
                          src={mdTrack.coverUrl}
                          alt={mdTrack.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                        />
                      ) : (
                        <Music2 className="w-5 h-5 text-emerald-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h4 className="font-display text-sm font-semibold text-slate-100 truncate">
                        {mdTrack.title}
                      </h4>
                      <p className="text-xs text-slate-300 truncate">{mdTrack.artist}</p>
                      <div className="text-[11px] font-mono text-slate-500 mt-1 flex flex-wrap items-center gap-1.5 tabular-nums">
                        <span className="text-emerald-400 uppercase">Mdundo</span>
                        {mdTrack.genre && <span>· {mdTrack.genre}</span>}
                        {mdTrack.durationSec > 0 && <span>· {formatDurationSec(mdTrack.durationSec)}</span>}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onPlayGlobalTrack(mdTrack, 'full', undefined, mdQueueCtx)}
                      className={`flex-1 min-h-[44px] py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] whitespace-nowrap touch-manipulation ${
                        isSelected
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-[#1B2028] hover:bg-[#252B36] text-emerald-300 border border-emerald-500/40'
                      }`}
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{isSelected ? 'Playing' : 'Stream Full'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDownloadFullSongToDeviceAndLibrary(mdTrack)}
                      disabled={exportingId === mdTrack.id}
                      className="min-h-[44px] py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-[0.98] text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50 touch-manipulation"
                      title={`Download player-ready .${targetFmtLabel} & save to Offline Library`}
                    >
                      <Download className="w-4 h-4" />
                      <span>{exportingId === mdTrack.id ? 'Saving...' : `.${targetFmtLabel}`}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMp3JuiceTargetTrack(mdTrack)}
                      className="min-h-[44px] min-w-[44px] py-2 px-3 rounded-xl bg-[#13161B] hover:bg-[#1B2028] active:scale-95 border border-[#232833] text-amber-300 text-xs font-mono font-semibold touch-manipulation"
                      title="Choose quality & format (MP3/WAV/OGG/M4A)"
                    >
                      HQ
                    </button>

                    <button
                      type="button"
                      onClick={() => handleLoadPreviewIntoSampler(mdTrack)}
                      title="Load Mdundo track into Beat Pad chopper"
                      className="min-h-[44px] min-w-[44px] py-2 px-3 rounded-xl bg-[#13161B] hover:bg-[#1B2028] active:scale-95 border border-[#232833] text-slate-300 text-xs flex items-center justify-center touch-manipulation"
                    >
                      <Sliders className="w-4 h-4 text-amber-400" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. Direct YouTube URL Deck & External Portals */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-xl bg-[#13161B] border border-[#232833] p-5 space-y-4">
          <h3 className="font-display text-base font-semibold text-slate-100">
            External Partner Portals (Optional)
          </h3>
          <p className="text-xs text-slate-400">
            Need raw external links for &ldquo;{searchQuery || 'new music'}&rdquo;? Open partner portals directly if needed.
          </p>

          <div className="flex flex-wrap gap-3">
            <a
              href={mp3JuiceSearchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 py-2.5 px-4 rounded-lg bg-[#1B2028] hover:bg-[#252B36] text-amber-400 font-semibold text-xs border border-amber-500/35 flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <span>MP3Juice Portal</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <a
              href={youtubeSearchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 py-2.5 px-4 rounded-lg bg-[#1B2028] hover:bg-[#252B36] text-slate-100 font-medium text-xs border border-[#2A313E] flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <Video className="w-3.5 h-3.5 text-amber-400" />
              <span>YouTube Search</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        {/* YouTube Direct URL Previewer */}
        <div className="lg:col-span-7 rounded-xl bg-[#13161B] border border-[#232833] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-semibold text-slate-100">
              Direct YouTube Link Listening Deck
            </h3>
            {ytMeta?.title && (
              <span className="text-xs text-amber-400 truncate max-w-[220px]">{ytMeta.title}</span>
            )}
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              value={youtubeUrl}
              onChange={(e) => setYoutubeUrl(e.target.value)}
              placeholder="Paste YouTube watch or share URL..."
              className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
            />
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleLookupYoutube()}
                disabled={ytLoading}
                className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 rounded-xl bg-[#1B2028] hover:bg-[#252B36] text-slate-100 text-xs font-medium border border-[#2A313E] whitespace-nowrap touch-manipulation"
              >
                {ytLoading ? 'Loading...' : 'Load Info'}
              </button>
              <button
                type="button"
                onClick={() => void handlePlayAndAutoRecordYoutubeDeck()}
                disabled={ytLoading || !ytVideoId}
                className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-40 text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap touch-manipulation transition-all"
              >
                <CircleDot className="w-3.5 h-3.5" />
                <span>Play &amp; Auto-Record</span>
              </button>
            </div>
          </div>

          {ytVideoId ? (
            <div className="aspect-video max-h-[260px] w-full rounded-lg overflow-hidden border border-[#232833] bg-black">
              <iframe
                title="YouTube studio preview"
                src={`https://www.youtube.com/embed/${ytVideoId}`}
                className="w-full h-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          ) : (
            <div className="aspect-video max-h-[260px] w-full rounded-lg border border-[#232833] bg-[#0B0D10] flex items-center justify-center text-xs text-slate-500">
              Paste a valid YouTube link to listen &amp; auto-record inside Discover.
            </div>
          )}
        </div>
      </div>

      {/* Format Converter & Sample-to-Pad Bar */}
      <div className="rounded-xl bg-[#13161B] border border-[#232833] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="font-display text-sm font-semibold text-slate-100">
              Convert Local or Sampled Audio to .{exportFormat.toUpperCase()} or Assign to Beat Pad
            </h3>
            <p className="text-xs text-slate-400">
              Upload any audio clip or click the sliders icon on any searched song above to transcode or chop onto your Beat Pads.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="px-4 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] text-slate-200 text-xs font-medium border border-[#232833] flex items-center gap-2 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-amber-400" />
              <span>Select Audio File</span>
              <input type="file" accept="audio/*" onChange={handleUploadCustomTrack} className="hidden" />
            </label>
            {customTrack && (
              <button
                type="button"
                onClick={() =>
                  handleDownloadTrack('custom', customTrack.title, undefined, 120, customTrack.buffer)
                }
                disabled={exportingId === 'custom'}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {exportingId === 'custom'
                    ? 'Exporting...'
                    : `Download ${customTrack.title}.${exportFormat}`}
                </span>
              </button>
            )}
          </div>
        </div>

        {customTrack && (
          <div className="pt-3 border-t border-[#232833] flex flex-wrap items-center gap-3 text-xs">
            <span className="text-slate-300 font-medium truncate max-w-[200px]">
              Sample: {customTrack.title}
            </span>
            <select
              value={padTargets.custom || 'airhorn'}
              onChange={(e) =>
                setPadTargets((prev) => ({ ...prev, custom: e.target.value as DrumPadId }))
              }
              className="px-2.5 py-1.5 rounded bg-[#0B0D10] border border-[#232833] text-xs text-slate-100"
            >
              {DRUM_PADS.map((p) => (
                <option key={p.id} value={p.id}>
                  Pad [{p.keyBind}] · {p.label}
                </option>
              ))}
            </select>
            <select
              value={sliceOffsets.custom || 0}
              onChange={(e) =>
                setSliceOffsets((prev) => ({ ...prev, custom: Number(e.target.value) }))
              }
              className="px-2.5 py-1.5 rounded bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 font-mono"
            >
              <option value={0}>Chop 0.0s</option>
              <option value={0.5}>Chop 0.5s</option>
              <option value={1.0}>Chop 1.0s</option>
              <option value={1.5}>Chop 1.5s</option>
            </select>
            <button
              type="button"
              onClick={() =>
                handleAssignTrackToPad('custom', {
                  sampleName: customTrack.title,
                  sourceType: 'custom_audio',
                  sourceTrackId: customTrack.id,
                  grooveStyle: 'afro',
                  bpm: 120,
                  rawBuffer: customTrack.buffer,
                })
              }
              disabled={assigningId === 'custom'}
              className="px-3.5 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] text-amber-400 font-semibold border border-amber-500/40 flex items-center gap-1.5 whitespace-nowrap"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>{assigningId === 'custom' ? 'Assigning...' : 'Assign to Beat Pad'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Curated Global Studio Instrumentals (Kenya to the World) */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-semibold text-slate-100">
              Global Instrumentals &amp; Instant Pad Samples ({DISCOVER_CATALOG_TRACKS.length})
            </h3>
            <p className="text-xs text-slate-400">
              Kenya (Gengetone, Benga, Arbantone, Drill, Gospel) · Africa &amp; Islands · Global Studio Beats
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#13161B] border border-[#232833]">
              {(
                [
                  { id: 'all', label: `All (${DISCOVER_CATALOG_TRACKS.length})` },
                  { id: 'kenya', label: 'Kenya' },
                  { id: 'africa_caribbean', label: 'Africa & Islands' },
                  { id: 'global', label: 'Global' },
                ] as const
              ).map((reg) => (
                <button
                  key={reg.id}
                  type="button"
                  onClick={() => setCatalogRegionFilter(reg.id)}
                  className={`px-2.5 py-1 rounded text-xs font-medium ${
                    catalogRegionFilter === reg.id
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:bg-[#1B2028]'
                  }`}
                >
                  {reg.label}
                </button>
              ))}
            </div>
            {padAssignments.length > 0 && (
              <button
                type="button"
                onClick={onNavigateToCreation}
                className="text-xs font-medium text-amber-400 hover:underline inline-flex items-center gap-1"
              >
                <span>{padAssignments.length} pad sample{padAssignments.length > 1 ? 's' : ''} mapped</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {DISCOVER_CATALOG_TRACKS.filter(
            (t) => catalogRegionFilter === 'all' || t.region === catalogRegionFilter
          ).map((track) => {
            const isLoaded = persistentPlayer?.track.id === track.id;
            const selectedPad = padTargets[track.id] || 'pluck';
            const selectedOffset = sliceOffsets[track.id] || 0;
            return (
              <div
                key={track.id}
                className={`rounded-xl bg-[#13161B] border overflow-hidden flex flex-col justify-between ${
                  isLoaded ? 'border-amber-500/60' : 'border-[#232833]'
                }`}
              >
                <div className="relative aspect-square bg-[#0B0D10] overflow-hidden">
                  <img
                    src={track.coverUrl}
                    alt={`${track.title} by ${track.artist}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
                  <div className="absolute top-3 left-3 px-2 py-0.5 rounded bg-black/70 border border-white/10 text-[10px] font-mono text-amber-300">
                    {track.regionLabel}
                  </div>
                  <button
                    type="button"
                    onClick={() => onPlayCatalogTrack(track)}
                    aria-label={`Play ${track.title} in floating player`}
                    className="absolute bottom-3 right-3 w-11 h-11 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center justify-center shadow-lg transition-transform active:scale-95"
                  >
                    <Play className="w-4 h-4 ml-0.5" />
                  </button>
                </div>

                <div className="p-4 space-y-3">
                  <div>
                    <div className="text-xs text-slate-400 font-mono tabular-nums">
                      {track.genre} · {track.bpm} BPM · {track.musicalKey} · {track.durationLabel}
                    </div>
                    <h4 className="font-display text-base font-semibold text-slate-100 mt-1 flex items-center gap-1.5">
                      <Music2 className="w-4 h-4 text-amber-400 shrink-0" />
                      <span className="truncate">{track.title}</span>
                    </h4>
                    <p className="text-xs text-slate-400">{track.artist}</p>
                  </div>

                  {/* Assign Sample to Global Beat Pad Controls */}
                  <div className="p-2.5 rounded-lg bg-[#0B0D10] border border-[#232833] space-y-2">
                    <div className="text-[11px] font-medium text-slate-300">
                      Assign Sample to Global Pad
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={selectedPad}
                        onChange={(e) =>
                          setPadTargets((prev) => ({
                            ...prev,
                            [track.id]: e.target.value as DrumPadId,
                          }))
                        }
                        aria-label={`Select beat pad for ${track.title}`}
                        className="px-2 py-1.5 rounded bg-[#13161B] border border-[#232833] text-[11px] text-slate-100"
                      >
                        <optgroup label="Core Studio (16)">
                          {DRUM_PADS.filter((p) => p.originGroup === 'core').map((p) => (
                            <option key={p.id} value={p.id}>
                              [{p.keyBind}] {p.label}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Kenya & East Africa (8)">
                          {DRUM_PADS.filter((p) => p.originGroup === 'kenya').map((p) => (
                            <option key={p.id} value={p.id}>
                              [{p.keyBind}] {p.label} ({p.regionHint})
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Global World Perc & Melodic (8)">
                          {DRUM_PADS.filter((p) => p.originGroup === 'global').map((p) => (
                            <option key={p.id} value={p.id}>
                              [{p.keyBind}] {p.label} ({p.regionHint})
                            </option>
                          ))}
                        </optgroup>
                      </select>
                      <select
                        value={selectedOffset}
                        onChange={(e) =>
                          setSliceOffsets((prev) => ({
                            ...prev,
                            [track.id]: Number(e.target.value),
                          }))
                        }
                        aria-label={`Select chop time for ${track.title}`}
                        className="px-2 py-1.5 rounded bg-[#13161B] border border-[#232833] text-[11px] text-slate-100 font-mono"
                      >
                        <option value={0}>Chop 0.0s</option>
                        <option value={0.5}>Chop 0.5s</option>
                        <option value={1.0}>Chop 1.0s</option>
                        <option value={1.5}>Chop 1.5s</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleAssignTrackToPad(track.id, {
                          sampleName: track.title,
                          sourceType: 'catalog',
                          sourceTrackId: track.id,
                          grooveStyle: track.grooveStyle,
                          bpm: track.bpm,
                        })
                      }
                      disabled={assigningId === track.id}
                      className="w-full py-1.5 px-3 rounded bg-[#1B2028] hover:bg-[#252B36] text-amber-400 text-xs font-semibold border border-amber-500/35 flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                    >
                      <Sliders className="w-3.5 h-3.5" />
                      <span>{assigningId === track.id ? 'Assigning...' : 'Send to Beat Pad'}</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        handleDownloadFullSongToDeviceAndLibrary({
                          id: track.id,
                          title: track.title,
                          artist: track.artist,
                          genre: track.genre,
                          durationSec: 180,
                          coverUrl: track.coverUrl,
                          source: 'catalog',
                          grooveStyle: track.grooveStyle,
                          bpm: track.bpm,
                        })
                      }
                      disabled={exportingId === track.id}
                      className="flex-1 py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shadow-sm"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>
                        {exportingId === track.id ? 'Downloading...' : 'Download Full Song'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        handleDownloadTrack(track.id, track.title, track.grooveStyle, track.bpm)
                      }
                      disabled={exportingId === track.id}
                      className="py-2 px-2.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] text-slate-100 text-xs font-medium border border-[#2A313E] flex items-center justify-center gap-1"
                      title="Export format"
                    >
                      <span>.{exportFormat.toUpperCase()}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onSupportCreator({
                          handle: track.sodaHandle,
                          name: track.artist,
                          role: track.role,
                        })
                      }
                      className="py-2 px-3 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-xs font-medium border border-amber-500/40 flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <CupSoda className="w-3.5 h-3.5" />
                      <span>BuymeSoda</span>
                    </button>
                  </div>

                  {(() => {
                    const catalogMeta: DiscoverSocialTrackMeta = {
                      id: `catalog_${track.id}`,
                      title: track.title,
                      artist: track.artist,
                      genre: track.genre,
                      bpm: track.bpm,
                      musicalKey: track.musicalKey,
                      source: 'catalog',
                    };
                    const isCatShareOn = Boolean(socialShareToggles[catalogMeta.id]);
                    const catDraft = isCatShareOn ? buildSocialTrackPost(catalogMeta) : null;
                    return (
                      <div className="pt-1 space-y-2">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isCatShareOn}
                          onClick={() => handleToggleSocialShare(catalogMeta)}
                          className={`w-full py-2 px-3 rounded-lg border text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${
                            isCatShareOn
                              ? 'bg-purple-500/20 border-purple-400/60 text-purple-200'
                              : 'bg-[#0B0D10] hover:bg-[#1B2028] border-[#232833] text-slate-300'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <Share2 className="w-3.5 h-3.5 text-purple-300" />
                            <span>Share to Social</span>
                          </span>
                          <span
                            className={`w-7 h-4 rounded-full p-0.5 transition-colors inline-flex items-center ${
                              isCatShareOn ? 'bg-purple-500 justify-end' : 'bg-[#252B36] justify-start'
                            }`}
                          >
                            <span className="w-3 h-3 rounded-full bg-white" />
                          </span>
                        </button>

                        {catDraft && (
                          <div className="rounded-lg bg-[#0B0D10] border border-purple-500/35 p-2.5 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-semibold text-purple-300">
                                Track Metadata + Studio Link Ready
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleCopySocialDraft(catalogMeta)}
                                  className="px-2 py-0.5 rounded bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-[10px] text-slate-200 inline-flex items-center gap-1"
                                >
                                  {copiedSocialDraftId === catalogMeta.id ? (
                                    <Check className="w-3 h-3 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                  <span>{copiedSocialDraftId === catalogMeta.id ? 'Copied' : 'Copy'}</span>
                                </button>
                                {onShareTrackToSocial && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenFormattedInSocialHub(catalogMeta)}
                                    className="px-2 py-0.5 rounded bg-purple-500 hover:bg-purple-400 text-slate-950 text-[10px] font-semibold inline-flex items-center gap-1"
                                  >
                                    <span>Social Hub</span>
                                    <ArrowRight className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                            <pre className="whitespace-pre-wrap text-[10px] font-mono text-slate-300 bg-[#13161B] border border-[#232833] rounded p-2 leading-relaxed">
                              {`${catDraft.headline}\n${catDraft.formattedPost}`}
                            </pre>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            );
          })}
        </div>
      </div>
        </>
      )}
      <Mp3JuiceDownloadModal
        isOpen={Boolean(mp3JuiceTargetTrack)}
        onClose={() => setMp3JuiceTargetTrack(null)}
        track={mp3JuiceTargetTrack}
        onConvertedBlobReady={(convertedTrack, blob, isFull, convertedFormat) => {
          void saveConvertedTrackToOfflineLibrary(
            { ...convertedTrack, format: convertedFormat },
            blob
          );
          if (isFull) {
            setStatusMsg(`Converted full song "${convertedTrack.title}" and cached it in your Offline Library.`);
          } else {
            setStatusMsg(`Cached "${convertedTrack.title}" in your Offline Library.`);
          }
        }}
      />
      <SmartPlaylistModal
        isOpen={showSmartPlaylistModal}
        onClose={() => setShowSmartPlaylistModal(false)}
        onPlayQueue={(tracks, title) => {
          if (tracks.length > 0) {
            onPlayGlobalTrack(tracks[0], 'full', undefined, {
              queue: tracks,
              queueIndex: 0,
              queueLabel: title,
            });
          }
        }}
        onNotify={(msg) => setStatusMsg(msg)}
        onError={(msg) => setStatusMsg(msg)}
      />
    </PullToRefreshContainer>
  );
}
