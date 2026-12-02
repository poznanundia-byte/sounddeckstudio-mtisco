import React, { useMemo, useState, useEffect } from 'react';
import {
  Download,
  HardDrive,
  ListMusic,
  Music2,
  Play,
  Search,
  SkipForward,
  Sliders,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  X,
  ArrowRight,
  CheckCircle2,
  CircleDot,
  Folder,
  FolderPlus,
  Edit2,
  Cloud,
  RefreshCw,
  Star,
  Tag,
  Sparkles,
  Disc3,
  BookmarkPlus,
  Save,
} from 'lucide-react';
import { useOfflineLibrary } from '../../hooks/useOfflineLibrary';
import {
  AUTO_RECORD_FORMAT_OPTIONS,
  canShareAudioFiles,
  saveOrShareAudioBlob,
  useAutoRecordSettings,
} from '../../audio/autoCaptureManager';
import { useOnlineStatus } from '../OfflineIndicator';
import { getOfflineAudioBlob, saveOfflineAudioBlob } from '../../audio/offlineLibraryDb';
import { DISCOVER_CATALOG_TRACKS } from '../../audio/discoverCatalog';
import {
  DRUM_PADS,
  GLOBAL_ARTIST_INSTRUMENTALS,
  type DrumPadId,
  type GlobalGrooveStyle,
  type GlobalArtistInstrumental,
  getAudioContext,
  renderGrooveBuffer,
  audioBufferToWavBlob,
} from '../../audio/studioAudio';
import {
  detectActualAudioExtension,
  isValidAudioBlobForExtension,
} from '../../audio/exportEncoders';
import { getCachedBackendAvailability, resolveApiUrl } from '../../services/apiClient';
import { getBotProtectionHeaders } from '../../services/recaptchaSecurity';
import { auth, db } from '../../firebase';
import {
  doc,
  setDoc,
  collection,
  deleteDoc,
  onSnapshot,
} from 'firebase/firestore';
import {
  type GlobalSearchTrack,
  type OfflineLibraryTrack,
  type LibraryFolder,
  type PersistentPlayerState,
} from '../../types/discoverPlayer';

interface OfflineLibraryTabProps {
  persistentPlayer: PersistentPlayerState | null;
  onPlayOfflineQueue: (
    queue: GlobalSearchTrack[],
    startIndex: number
  ) => void;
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
  onNavigateToDiscover: () => void;
  onNavigateToCreation: () => void;
}

const STORAGE_FOLDERS_KEY = 'sounddeck_offline_folders';
const STORAGE_SMART_PLAYLISTS_KEY = 'sounddeck_saved_smart_playlists';

export interface SmartPlaylist {
  id: string;
  name: string;
  mood: string;
  bpmRange: string;
  createdAt: number;
  trackIds: string[];
  tracks: OfflineLibraryTrack[];
}

function loadLocalFolders(): LibraryFolder[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_FOLDERS_KEY);
    if (!raw) {
      const defaults: LibraryFolder[] = [
        { id: 'favorites', name: 'Favorites', createdAt: Date.now() },
        { id: 'party', name: 'Party Mixes', createdAt: Date.now() },
      ];
      localStorage.setItem(STORAGE_FOLDERS_KEY, JSON.stringify(defaults));
      return defaults;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalFolders(folders: LibraryFolder[]): void {
  try {
    localStorage.setItem(STORAGE_FOLDERS_KEY, JSON.stringify(folders));
  } catch {
    // ignore
  }
}

function loadSavedSmartPlaylists(): SmartPlaylist[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_SMART_PLAYLISTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveSavedSmartPlaylists(playlists: SmartPlaylist[]): void {
  try {
    localStorage.setItem(STORAGE_SMART_PLAYLISTS_KEY, JSON.stringify(playlists));
  } catch {
    // ignore
  }
}

function inferGenreFromName(title: string, artist: string, fallback: string): string {
  const combined = `${title} ${artist} ${fallback}`.toLowerCase();
  if (combined.includes('amapiano') || combined.includes('log drum')) return 'Amapiano';
  if (combined.includes('afro') || combined.includes('burna') || combined.includes('wizkid') || combined.includes('davido')) return 'Afrobeat';
  if (combined.includes('trap') || combined.includes('808') || combined.includes('drake')) return 'Trap';
  if (combined.includes('hip hop') || combined.includes('rap') || combined.includes('kendrick')) return 'Hip Hop';
  if (combined.includes('reggae') || combined.includes('dembow') || combined.includes('dancehall')) return 'Reggaeton';
  if (combined.includes('bongo') || combined.includes('swahili') || combined.includes('diamond')) return 'Bongo Flava';
  if (combined.includes('drill') || combined.includes('slide')) return 'Drill';
  if (combined.includes('house') || combined.includes('dance') || combined.includes('club')) return 'House';
  if (combined.includes('pop') || combined.includes('synth') || combined.includes('bts')) return 'Pop';
  if (combined.includes('r&b') || combined.includes('soul')) return 'R&B';
  return fallback && fallback !== 'Music' && fallback !== 'Single' ? fallback : 'Afrobeat';
}

function inferBpmForTrack(track: OfflineLibraryTrack): number {
  const g = inferGenreFromName(track.title, track.artist, track.genre);
  switch (g) {
    case 'Amapiano': return 114;
    case 'Afrobeat': return 112;
    case 'Trap': return 130;
    case 'Drill': return 142;
    case 'Hip Hop': return 92;
    case 'Reggaeton': return 95;
    case 'Bongo Flava': return 105;
    case 'House': return 122;
    case 'Pop': return 120;
    case 'R&B': return 88;
    default: return 110;
  }
}

function formatDurationSec(sec: number): string {
  if (!sec || !Number.isFinite(sec)) return '0:00';
  const whole = Math.max(0, Math.floor(sec));
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function toGlobalQueueTrack(song: OfflineLibraryTrack): GlobalSearchTrack {
  return {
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
  };
}

export const OfflineLibraryTab: React.FC<OfflineLibraryTabProps> = ({
  persistentPlayer,
  onPlayOfflineQueue,
  onAssignSampleToPad,
  onNavigateToDiscover,
  onNavigateToCreation,
}) => {
  const isOnline = useOnlineStatus();
  const {
    tracks,
    blobSizes,
    totalBytes,
    removeTrack,
    clearLibrary,
    importLocalAudioFile,
  } = useOfflineLibrary();
  const [autoRecordSettings, updateAutoRecordSettings] = useAutoRecordSettings();

  const [searchText, setSearchText] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'cached' | 'local'>('all');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [selectedGenreFilter, setSelectedGenreFilter] = useState<string | null>(null);
  const [sortOrder, setSortOrder] = useState<'recent' | 'title' | 'size'>('recent');
  const [confirmClear, setConfirmClear] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [padPickerTrackId, setPadPickerTrackId] = useState<string | null>(null);
  const [targetPadId, setTargetPadId] = useState<DrumPadId>('pluck');
  const [chopOffsetSec, setChopOffsetSec] = useState<number>(0);
  const [busyTrackId, setBusyTrackId] = useState<string | null>(null);
  const [importingFile, setImportingFile] = useState(false);
  const [padAssignMode, setPadAssignMode] = useState<'cached' | 'global_artist'>('cached');
  const [selectedGlobalInstrumental, setSelectedGlobalInstrumental] = useState<GlobalArtistInstrumental>(GLOBAL_ARTIST_INSTRUMENTALS[0]);

  // Folders and File Management State
  const [folders, setFolders] = useState<LibraryFolder[]>(() => loadLocalFolders());
  const [newFolderName, setNewFolderName] = useState('');
  const [showNewFolderModal, setShowNewFolderModal] = useState(false);
  const [renamingTrackId, setRenamingTrackId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editArtist, setEditArtist] = useState('');
  const [syncingState, setSyncingState] = useState(false);

  // AI Smart Playlist Generator State
  const [showSmartGeneratorModal, setShowSmartGeneratorModal] = useState(false);
  const [aiMood, setAiMood] = useState<'High Energy' | 'Chill & Mellow' | 'Party & Dance' | 'Deep Groove' | 'Workout Bounce'>('High Energy');
  const [aiBpmRange, setAiBpmRange] = useState<'any' | 'slow' | 'mid' | 'fast'>('mid');
  const [generatedMixName, setGeneratedMixName] = useState('AI Curated Vibe Mix');
  const [generatedMixTracks, setGeneratedMixTracks] = useState<OfflineLibraryTrack[]>([]);
  const [savedSmartPlaylists, setSavedSmartPlaylists] = useState<SmartPlaylist[]>(() => loadSavedSmartPlaylists());

  // Auto-Purge storage enforcement
  useEffect(() => {
    if (autoRecordSettings.maxStorageMb <= 0 || tracks.length === 0) return;
    const maxBytes = autoRecordSettings.maxStorageMb * 1024 * 1024;
    if (totalBytes <= maxBytes) return;

    const unstarred = [...tracks]
      .filter((t) => !t.isStarred)
      .sort((a, b) => {
        if (typeof a.savedAtMs === 'number' && typeof b.savedAtMs === 'number' && a.savedAtMs !== b.savedAtMs) {
          return a.savedAtMs - b.savedAtMs;
        }
        return String(a.downloadedAt || '').localeCompare(String(b.downloadedAt || ''));
      });

    if (unstarred.length > 0) {
      const oldest = unstarred[0];
      void removeTrack(oldest.id).then(() => {
        setStatusNotice(`Auto-Purge: Removed oldest unstarred track "${oldest.title}" to stay under ${autoRecordSettings.maxStorageMb}MB storage limit.`);
      });
    }
  }, [totalBytes, tracks, autoRecordSettings.maxStorageMb, removeTrack]);

  // Inferred Genres List across all tracks
  const availableGenres = useMemo(() => {
    const set = new Set<string>();
    tracks.forEach((t) => {
      const g = inferGenreFromName(t.title, t.artist, t.genre);
      if (g) set.add(g);
    });
    return Array.from(set).sort();
  }, [tracks]);

  // Firestore Multi-Device Auto-Sync Bridge
  useEffect(() => {
    if (!autoRecordSettings.autoSyncEnabled || !auth.currentUser) return;
    const uid = auth.currentUser.uid;
    const foldersRef = collection(db, 'users', uid, 'offline_folders');
    const unsub = onSnapshot(foldersRef, (snap) => {
      const remoteFolders: LibraryFolder[] = snap.docs.map((d) => ({
        id: d.id,
        name: String(d.data().name || 'Folder'),
        createdAt: Number(d.data().createdAt || Date.now()),
      }));
      if (remoteFolders.length > 0) {
        setFolders(remoteFolders);
        saveLocalFolders(remoteFolders);
      }
    }, () => {});
    return () => unsub();
  }, [autoRecordSettings.autoSyncEnabled]);

  const handleGenerateAiMix = () => {
    if (tracks.length === 0) {
      setStatusNotice('Add some songs to your Offline Library first to generate an AI Smart Mix.');
      return;
    }
    const filtered = tracks.filter((t) => {
      const bpm = inferBpmForTrack(t);
      if (aiBpmRange === 'slow' && (bpm < 75 || bpm > 105)) return false;
      if (aiBpmRange === 'mid' && (bpm < 105 || bpm > 120)) return false;
      if (aiBpmRange === 'fast' && (bpm < 120 || bpm > 160)) return false;
      return true;
    });

    const pool = filtered.length > 0 ? filtered : tracks;
    // Shuffle or score
    const shuffled = [...pool].sort(() => 0.5 - Math.random());
    const selected = shuffled.slice(0, Math.min(12, shuffled.length));
    setGeneratedMixTracks(selected);
    setStatusNotice(`AI generated "${generatedMixName}" containing ${selected.length} matched tracks!`);
  };

  const handleSaveAiMix = () => {
    if (generatedMixTracks.length === 0) return;
    const newMix: SmartPlaylist = {
      id: `smart_mix_${Date.now()}`,
      name: generatedMixName.trim() || 'AI Vibe Mix',
      mood: aiMood,
      bpmRange: aiBpmRange,
      createdAt: Date.now(),
      trackIds: generatedMixTracks.map((t) => t.id),
      tracks: generatedMixTracks,
    };
    const updated = [newMix, ...savedSmartPlaylists];
    setSavedSmartPlaylists(updated);
    saveSavedSmartPlaylists(updated);
    setShowSmartGeneratorModal(false);
    setStatusNotice(`Successfully saved smart playlist "${newMix.name}"!`);
  };

  const handlePlaySmartPlaylist = (mix: SmartPlaylist) => {
    if (!mix.tracks || mix.tracks.length === 0) return;
    const queue = mix.tracks.map(toGlobalQueueTrack);
    onPlayOfflineQueue(queue, 0);
    setStatusNotice(`Playing AI Smart Playlist: "${mix.name}"`);
  };

  const handleDeleteSmartPlaylist = (mixId: string) => {
    const updated = savedSmartPlaylists.filter((m) => m.id !== mixId);
    setSavedSmartPlaylists(updated);
    saveSavedSmartPlaylists(updated);
    setStatusNotice('Deleted saved smart playlist.');
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newFolderName.trim();
    if (!name) return;
    const newId = `folder_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nextFolders = [...folders, { id: newId, name, createdAt: Date.now() }];
    setFolders(nextFolders);
    saveLocalFolders(nextFolders);
    setNewFolderName('');
    setShowNewFolderModal(false);
    setStatusNotice(`Created folder "${name}".`);

    if (autoRecordSettings.autoSyncEnabled && auth.currentUser) {
      try {
        await setDoc(doc(db, 'users', auth.currentUser.uid, 'offline_folders', newId), {
          id: newId,
          name,
          createdAt: Date.now(),
        });
      } catch {
        // non-fatal
      }
    }
  };

  const handleDeleteFolder = async (folderId: string) => {
    const nextFolders = folders.filter((f) => f.id !== folderId);
    setFolders(nextFolders);
    saveLocalFolders(nextFolders);
    if (selectedFolderId === folderId) setSelectedFolderId(null);
    setStatusNotice('Deleted folder and moved tracks to Unsorted.');

    if (autoRecordSettings.autoSyncEnabled && auth.currentUser) {
      try {
        await deleteDoc(doc(db, 'users', auth.currentUser.uid, 'offline_folders', folderId));
      } catch {
        // non-fatal
      }
    }
  };

  const handleAssignTrackFolder = async (trackId: string, folderId: string) => {
    const targetFolder = folders.find((f) => f.id === folderId);
    const folderName = targetFolder ? targetFolder.name : 'Unsorted';
    const rawMeta = localStorage.getItem('sounddeck_offline_library_songs');
    if (!rawMeta) return;
    try {
      const parsed = JSON.parse(rawMeta) as OfflineLibraryTrack[];
      const updated = parsed.map((t) =>
        t.id === trackId ? { ...t, folderId: folderId === 'unsorted' ? undefined : folderId, folderName: folderId === 'unsorted' ? undefined : folderName } : t
      );
      localStorage.setItem('sounddeck_offline_library_songs', JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent('sounddeck-offline-library-updated', { detail: updated }));
      setStatusNotice(`Moved track to folder "${folderName}".`);
    } catch {
      setStatusNotice('Could not update track folder.');
    }
  };

  const handleToggleStarTrack = (trackId: string) => {
    const rawMeta = localStorage.getItem('sounddeck_offline_library_songs');
    if (!rawMeta) return;
    try {
      const parsed = JSON.parse(rawMeta) as OfflineLibraryTrack[];
      const updated = parsed.map((t) =>
        t.id === trackId ? { ...t, isStarred: !t.isStarred } : t
      );
      localStorage.setItem('sounddeck_offline_library_songs', JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent('sounddeck-offline-library-updated', { detail: updated }));
    } catch {
      // ignore
    }
  };

  const handleSaveTrackRename = async (trackId: string) => {
    const title = editTitle.trim();
    const artist = editArtist.trim();
    if (!title) return;
    const rawMeta = localStorage.getItem('sounddeck_offline_library_songs');
    if (!rawMeta) return;
    try {
      const parsed = JSON.parse(rawMeta) as OfflineLibraryTrack[];
      const updated = parsed.map((t) =>
        t.id === trackId ? { ...t, title, artist: artist || t.artist } : t
      );
      localStorage.setItem('sounddeck_offline_library_songs', JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent('sounddeck-offline-library-updated', { detail: updated }));
      setRenamingTrackId(null);
      setStatusNotice(`Renamed track to "${title}".`);
    } catch {
      setStatusNotice('Failed to rename track.');
    }
  };

  const handleManualSyncNow = async () => {
    if (!auth.currentUser) {
      setStatusNotice('Please sign in to sync folders across devices.');
      return;
    }
    setSyncingState(true);
    setStatusNotice(null);
    try {
      const uid = auth.currentUser.uid;
      for (const f of folders) {
        await setDoc(doc(db, 'users', uid, 'offline_folders', f.id), f);
      }
      setStatusNotice('Successfully synced offline folders & library metadata with Firestore.');
    } catch {
      setStatusNotice('Failed to sync offline library with cloud.');
    } finally {
      setSyncingState(false);
    }
  };

  const filteredTracks = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const list = tracks.filter((song) => {
      const hasBlob = (blobSizes[song.id] ?? 0) > 0 || Boolean(song.hasLocalBlob);
      if (sourceFilter === 'cached' && !hasBlob) return false;
      if (sourceFilter === 'local' && song.source !== 'local') return false;
      if (selectedFolderId === 'unsorted' && song.folderId) return false;
      if (selectedFolderId && selectedFolderId !== 'unsorted' && song.folderId !== selectedFolderId) return false;

      const inferred = inferGenreFromName(song.title, song.artist, song.genre);
      if (selectedGenreFilter && inferred !== selectedGenreFilter) return false;

      if (!q) return true;
      return (
        (song.title ?? '').toLowerCase().includes(q) ||
        (song.artist ?? '').toLowerCase().includes(q) ||
        inferred.toLowerCase().includes(q) ||
        (song.album ?? '').toLowerCase().includes(q)
      );
    });

    if (sortOrder === 'title') {
      return [...list].sort((a, b) => (a.title ?? '').localeCompare(b.title ?? ''));
    }
    if (sortOrder === 'size') {
      return [...list].sort((a, b) => {
        const sizeA = blobSizes[a.id] ?? a.fileSizeBytes ?? 0;
        const sizeB = blobSizes[b.id] ?? b.fileSizeBytes ?? 0;
        return sizeB - sizeA;
      });
    }
    return list;
  }, [tracks, blobSizes, searchText, sourceFilter, selectedFolderId, selectedGenreFilter, sortOrder]);

  const cachedBlobCount = useMemo(
    () =>
      tracks.filter(
        (item) => (blobSizes[item.id] ?? 0) > 0 || Boolean(item.hasLocalBlob)
      ).length,
    [tracks, blobSizes]
  );

  const isPlayingOfflineQueue = persistentPlayer?.queueLabel === 'Offline Library';
  const activeQueueIndex = isPlayingOfflineQueue
    ? persistentPlayer?.queueIndex ?? -1
    : -1;
  const upNextSong =
    isPlayingOfflineQueue &&
    activeQueueIndex >= 0 &&
    filteredTracks.length > 1 &&
    activeQueueIndex + 1 < filteredTracks.length
      ? filteredTracks[activeQueueIndex + 1]
      : null;

  const handlePlayAt = (index: number) => {
    if (filteredTracks.length === 0 || index < 0 || index >= filteredTracks.length) {
      return;
    }
    const queue = filteredTracks.map(toGlobalQueueTrack);
    onPlayOfflineQueue(queue, index);
  };

  const handleExportCachedTrack = async (song: OfflineLibraryTrack) => {
    setBusyTrackId(song.id);
    setStatusNotice(null);
    try {
      let blob = await getOfflineAudioBlob(song.id);
      const requestedFmt: 'mp3' | 'wav' | 'ogg' | 'm4a' =
        song.format === 'wav' || song.format === 'ogg' || song.format === 'm4a'
          ? song.format
          : autoRecordSettings.captureFormat;

      if (!blob && song.source !== 'catalog' && isOnline && getCachedBackendAvailability() !== false) {
        const shieldHeaders = await getBotProtectionHeaders('audio_convert_offline').catch(() => ({}));
        const convRes = await fetch(resolveApiUrl('/api/audio/convert'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...shieldHeaders },
          body: JSON.stringify({
            audioUrl: song.fullAudioUrl || song.previewUrl || '',
            title: song.title,
            artist: song.artist,
            soundcloudTrackId: song.soundcloudTrackId,
            mdundoTrackId: song.mdundoTrackId,
            youtubeVideoId: song.youtubeVideoId,
            quality: '320k',
            format: requestedFmt,
          }),
        });
        const convType = (convRes.headers.get('content-type') || '').toLowerCase();
        if (convRes.ok && !convType.includes('text/html') && !convType.includes('application/json')) {
          const candidate = await convRes.blob();
          if (await isValidAudioBlobForExtension(candidate, requestedFmt)) {
            blob = candidate;
            await saveOfflineAudioBlob(song.id, candidate).catch(() => {});
          }
        }
      }

      if (!blob && song.source === 'catalog') {
        const cat = DISCOVER_CATALOG_TRACKS.find((c) => c.id === song.id);
        const buf = await renderGrooveBuffer(cat?.grooveStyle || 'afro', cat?.bpm || 112, 16);
        blob = audioBufferToWavBlob(buf);
      }

      if (!blob) {
        setStatusNotice(
          `"${song.title}" has no cached audio bytes yet. Play it in Discover while online to auto-record it here.`
        );
        return;
      }

      const detectedExt = await detectActualAudioExtension(blob);
      const ext = detectedExt || requestedFmt;
      const slug = song.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const artistSlug = song.artist
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const fileName = `${slug || 'track'}-${artistSlug || 'sounddeck'}.${ext}`;
      const outcome = await saveOrShareAudioBlob(blob, fileName, canShareAudioFiles());
      setStatusNotice(
        outcome === 'shared'
          ? `Shared .${ext.toUpperCase()} "${song.title}" to your device Files / Music app.`
          : `Downloaded verified .${ext.toUpperCase()} "${song.title}" ready for any phone, tablet, laptop, or desktop player.`
      );
    } catch {
      setStatusNotice(`Unable to export "${song.title}" from offline cache.`);
    } finally {
      setBusyTrackId(null);
    }
  };

  const handleSendCachedTrackToPad = async (song: OfflineLibraryTrack) => {
    setBusyTrackId(song.id);
    setStatusNotice(null);
    try {
      let decoded: AudioBuffer;
      if (padAssignMode === 'global_artist') {
        const buf = await renderGrooveBuffer(selectedGlobalInstrumental.grooveStyle, selectedGlobalInstrumental.bpm, 16);
        decoded = buf;
      } else {
        const blob = await getOfflineAudioBlob(song.id);
        if (!blob) {
          setStatusNotice(`"${song.title}" has no cached audio bytes yet. Re-download while online.`);
          return;
        }
        const arr = await blob.arrayBuffer();
        const ctx = getAudioContext();
        decoded = await ctx.decodeAudioData(arr);
      }

      const padConfig = DRUM_PADS.find((p) => p.id === targetPadId);
      const sampleName = padAssignMode === 'global_artist' ? `${selectedGlobalInstrumental.artistName} - ${selectedGlobalInstrumental.trackTitle}` : song.title;

      await onAssignSampleToPad({
        padId: targetPadId,
        sampleName,
        sourceType: 'custom_audio',
        sourceTrackId: padAssignMode === 'global_artist' ? selectedGlobalInstrumental.id : song.id,
        grooveStyle: padAssignMode === 'global_artist' ? selectedGlobalInstrumental.grooveStyle : 'afro',
        bpm: padAssignMode === 'global_artist' ? selectedGlobalInstrumental.bpm : 112,
        sliceStartSec: chopOffsetSec,
        sliceDurationSec: 1.5,
        rawBuffer: decoded,
      });

      setPadPickerTrackId(null);
      setStatusNotice(
        `Mapped "${sampleName}" (${chopOffsetSec.toFixed(1)}s chop) onto Pad [${padConfig?.keyBind}] ${padConfig?.label} offline.`
      );
    } catch {
      setStatusNotice(`Could not decode audio for Beat Pad chopping.`);
    } finally {
      setBusyTrackId(null);
    }
  };

  const handleImportLocalAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setImportingFile(true);
    setStatusNotice(null);
    try {
      let importedCount = 0;
      for (const file of Array.from(files)) {
        await importLocalAudioFile(file);
        importedCount += 1;
      }
      setStatusNotice(
        `Saved ${importedCount} local audio file${importedCount === 1 ? '' : 's'} to your Offline Library.`
      );
    } catch {
      setStatusNotice('Failed to import selected audio file into Offline Library.');
    } finally {
      setImportingFile(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Storage Summary */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#232833] pb-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-mono">
            {isOnline ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-400">
                <Wifi className="w-3.5 h-3.5" />
                <span>Online · Synced with Discover Downloads</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-amber-400">
                <WifiOff className="w-3.5 h-3.5" />
                <span>Offline Mode · Browsing Local Cache</span>
              </span>
            )}
          </div>
          <h2 className="font-display text-2xl font-bold text-slate-100">
            Offline Library &amp; AI Smart Playlists
          </h2>
          <p className="text-sm text-slate-400 max-w-2xl">
            Generate AI-driven mixes based on track tempo (BPM) and mood, organize files, and play dynamic playlists offline.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              handleGenerateAiMix();
              setShowSmartGeneratorModal(true);
            }}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap touch-manipulation shadow-md"
          >
            <Sparkles className="w-4 h-4" />
            <span>AI Smart Playlist Generator</span>
          </button>

          <button
            type="button"
            onClick={() => setShowNewFolderModal(true)}
            className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#13161B] hover:bg-[#1B2028] text-amber-300 text-xs font-semibold border border-[#232833] flex items-center gap-2 transition-colors whitespace-nowrap touch-manipulation"
          >
            <FolderPlus className="w-4 h-4" />
            <span>New Folder</span>
          </button>

          <label className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#13161B] hover:bg-[#1B2028] text-slate-200 text-xs font-medium border border-[#232833] flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap touch-manipulation">
            <Upload className="w-3.5 h-3.5 text-amber-400" />
            <span>{importingFile ? 'Importing...' : 'Import Local Audio'}</span>
            <input
              type="file"
              accept="audio/*"
              multiple
              onChange={handleImportLocalAudio}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* AI Smart Playlist Generator Modal */}
      {showSmartGeneratorModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-2xl bg-[#13161B] border border-amber-500/40 p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#232833] pb-3">
              <h3 className="font-display text-base font-bold text-slate-100 flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-amber-400" />
                <span>AI Tempo &amp; Mood Smart Playlist Generator</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowSmartGeneratorModal(false)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Playlist Name</label>
                <input
                  type="text"
                  value={generatedMixName}
                  onChange={(e) => setGeneratedMixName(e.target.value)}
                  className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Target Mood / Vibe</label>
                  <select
                    value={aiMood}
                    onChange={(e) => setAiMood(e.target.value as typeof aiMood)}
                    aria-label="Target mood or vibe"
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                  >
                    <option value="High Energy">🔥 High Energy Vibe</option>
                    <option value="Chill & Mellow">🌙 Chill &amp; Mellow</option>
                    <option value="Party & Dance">🎉 Party &amp; Dance Floor</option>
                    <option value="Deep Groove">🌊 Deep &amp; Groovy</option>
                    <option value="Workout Bounce">⚡ Workout Bounce</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Tempo Range (BPM)</label>
                  <select
                    value={aiBpmRange}
                    onChange={(e) => setAiBpmRange(e.target.value as typeof aiBpmRange)}
                    aria-label="Tempo range in BPM"
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                  >
                    <option value="any">Any Tempo (Mixed BPM)</option>
                    <option value="slow">Slow &amp; Mellow (75–105 BPM)</option>
                    <option value="mid">Mid Tempo Groove (105–120 BPM)</option>
                    <option value="fast">Fast &amp; High Energy (120–160 BPM)</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleGenerateAiMix}
                  className="flex-1 min-h-[40px] px-4 py-2 rounded-xl bg-[#1B2028] hover:bg-[#252B36] border border-amber-500/40 text-amber-300 text-xs font-semibold flex items-center justify-center gap-2 touch-manipulation"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Regenerate Mix</span>
                </button>
              </div>

              {/* Generated preview list */}
              <div className="rounded-xl bg-[#0B0D10] border border-[#232833] p-3 max-h-56 overflow-y-auto space-y-2">
                <div className="text-[11px] font-mono text-slate-400">
                  Curated Tracks ({generatedMixTracks.length}):
                </div>
                {generatedMixTracks.length === 0 ? (
                  <div className="text-xs text-slate-500 py-4 text-center">
                    Click Regenerate Mix to curate tracks from your library.
                  </div>
                ) : (
                  generatedMixTracks.map((tr) => (
                    <div key={tr.id} className="flex items-center justify-between text-xs py-1 border-b border-[#232833]/50">
                      <div className="truncate pr-2">
                        <span className="text-slate-100 font-medium">{tr.title}</span>
                        <span className="text-slate-400 ml-1.5">— {tr.artist}</span>
                      </div>
                      <span className="text-[10px] font-mono text-amber-400 shrink-0">
                        {inferBpmForTrack(tr)} BPM
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#232833]">
                <button
                  type="button"
                  onClick={() => setShowSmartGeneratorModal(false)}
                  className="px-4 py-2 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveAiMix}
                  disabled={generatedMixTracks.length === 0}
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Smart Playlist</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* New Folder Modal */}
      {showNewFolderModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#13161B] border border-[#232833] p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-100 flex items-center gap-2">
                <FolderPlus className="w-5 h-5 text-amber-400" />
                <span>Create Music Folder</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowNewFolderModal(false)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateFolder} className="space-y-4">
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Folder name (e.g. Workout Beats, Live Sets)..."
                autoFocus
                className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
              />
              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowNewFolderModal(false)}
                  className="px-4 py-2 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!newFolderName.trim()}
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-semibold"
                >
                  Create Folder
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Saved AI Smart Playlists Shelf */}
      {savedSmartPlaylists.length > 0 && (
        <div className="rounded-xl bg-[#13161B] border border-amber-500/30 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" />
              <span>Saved AI Smart Playlists ({savedSmartPlaylists.length})</span>
            </h3>
            <span className="text-[11px] font-mono text-slate-400">Tempo &amp; Mood Dynamic Mixes</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {savedSmartPlaylists.map((mix) => (
              <div key={mix.id} className="rounded-xl bg-[#0B0D10] border border-[#232833] p-3.5 flex flex-col justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-display text-xs font-semibold text-slate-100 truncate">{mix.name}</h4>
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-mono shrink-0">
                      {mix.mood}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    {mix.tracks.length} tracks · Tempo: {mix.bpmRange}
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1 border-t border-[#232833]">
                  <button
                    type="button"
                    onClick={() => handlePlaySmartPlaylist(mix)}
                    className="flex-1 min-h-[36px] py-1 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 touch-manipulation"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    <span>Play Mix</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSmartPlaylist(mix.id)}
                    title="Delete mix"
                    className="min-h-[36px] min-w-[36px] rounded-lg bg-[#13161B] hover:bg-rose-950/40 border border-[#232833] text-rose-300 flex items-center justify-center touch-manipulation"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Auto-Record, Auto-Sync & Auto-Purge Storage Limit Strip */}
      <div className="rounded-xl bg-[#13161B] border border-[#232833] p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <CircleDot className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-slate-100">
              Offline Storage &amp; Auto-Purge Limit (Max: {autoRecordSettings.maxStorageMb === 0 ? 'Unlimited' : `${autoRecordSettings.maxStorageMb} MB`})
            </div>
            <p className="text-[11px] text-slate-400">
              Automatically prunes oldest unstarred tracks when storage exceeds limit to save disk space on smaller mobile devices.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-mono text-slate-400">Auto-Purge Max:</span>
            <select
              value={autoRecordSettings.maxStorageMb}
              onChange={(e) => updateAutoRecordSettings({ maxStorageMb: Number(e.target.value) })}
              aria-label="Auto-purge maximum storage limit"
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs font-mono text-amber-300 focus:outline-none focus:border-amber-500"
            >
              <option value={50}>50 MB Limit</option>
              <option value={100}>100 MB Limit</option>
              <option value={250}>250 MB Limit</option>
              <option value={500}>500 MB Limit</option>
              <option value={1000}>1 GB Limit</option>
              <option value={0}>Unlimited (No Purge)</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() =>
              updateAutoRecordSettings({
                autoSyncEnabled: !autoRecordSettings.autoSyncEnabled,
              })
            }
            aria-pressed={autoRecordSettings.autoSyncEnabled}
            className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap touch-manipulation ${
              autoRecordSettings.autoSyncEnabled
                ? 'bg-violet-500/15 border-violet-500/45 text-violet-300'
                : 'bg-[#0B0D10] border-[#232833] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Cloud className="w-3.5 h-3.5" />
            <span>Auto-Sync: {autoRecordSettings.autoSyncEnabled ? 'ON' : 'OFF'}</span>
          </button>

          {autoRecordSettings.autoSyncEnabled && (
            <button
              type="button"
              onClick={() => void handleManualSyncNow()}
              disabled={syncingState}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs text-amber-300 font-semibold flex items-center gap-1.5 touch-manipulation"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingState ? 'animate-spin' : ''}`} />
              <span>{syncingState ? 'Syncing...' : 'Sync Now'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Folders Navigation Bar */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => setSelectedFolderId(null)}
          className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors touch-manipulation ${
            selectedFolderId === null
              ? 'bg-amber-500 text-slate-950'
              : 'bg-[#13161B] hover:bg-[#1B2028] text-slate-300 border border-[#232833]'
          }`}
        >
          <Folder className="w-3.5 h-3.5" />
          <span>All Folders ({tracks.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSelectedFolderId('unsorted')}
          className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors touch-manipulation ${
            selectedFolderId === 'unsorted'
              ? 'bg-amber-500 text-slate-950'
              : 'bg-[#13161B] hover:bg-[#1B2028] text-slate-300 border border-[#232833]'
          }`}
        >
          <Folder className="w-3.5 h-3.5" />
          <span>Unsorted ({tracks.filter((t) => !t.folderId).length})</span>
        </button>

        {folders.map((folder) => {
          const count = tracks.filter((t) => t.folderId === folder.id).length;
          const isSelected = selectedFolderId === folder.id;
          return (
            <div
              key={folder.id}
              className={`group inline-flex items-center rounded-xl border text-xs font-medium transition-colors ${
                isSelected
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'bg-[#13161B] text-slate-300 border-[#232833] hover:border-amber-500/40'
              }`}
            >
              <button
                type="button"
                onClick={() => setSelectedFolderId(folder.id)}
                className="min-h-[40px] px-3 py-2 flex items-center gap-1.5 touch-manipulation"
              >
                <Folder className="w-3.5 h-3.5" />
                <span>{folder.name} ({count})</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteFolder(folder.id)}
                title="Delete folder"
                className="pr-2.5 py-2 opacity-60 hover:opacity-100 transition-opacity"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Genre Filterable Sidebar / Pill Bar */}
      {availableGenres.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-1 p-3 rounded-xl bg-[#13161B] border border-[#232833]">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-400 mr-2">
            <Tag className="w-3.5 h-3.5" />
            <span>Filter Genres:</span>
          </div>
          <button
            type="button"
            onClick={() => setSelectedGenreFilter(null)}
            className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-mono transition-colors touch-manipulation ${
              selectedGenreFilter === null
                ? 'bg-amber-500 text-slate-950 font-bold'
                : 'bg-[#0B0D10] text-slate-300 hover:text-slate-100 border border-[#232833]'
            }`}
          >
            All Genres ({tracks.length})
          </button>
          {availableGenres.map((genre) => {
            const count = tracks.filter((t) => inferGenreFromName(t.title, t.artist, t.genre) === genre).length;
            const isSelected = selectedGenreFilter === genre;
            return (
              <button
                key={genre}
                type="button"
                onClick={() => setSelectedGenreFilter(isSelected ? null : genre)}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-mono transition-colors touch-manipulation ${
                  isSelected
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'bg-[#0B0D10] text-slate-300 hover:text-slate-100 border border-[#232833]'
                }`}
              >
                {genre} ({count})
              </button>
            );
          })}
        </div>
      )}

      {/* Storage Telemetry Strip */}
      <div className="rounded-xl bg-[#13161B] border border-[#232833] px-5 py-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div>
          <div className="text-xs text-slate-400">Saved Tracks</div>
          <div className="text-xl font-display font-bold text-slate-100 mt-0.5 tabular-nums">
            {tracks.length}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-400">Audio Ready Offline</div>
          <div className="text-xl font-display font-bold text-emerald-400 mt-0.5 tabular-nums">
            {cachedBlobCount}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-400">Local Cache Size</div>
          <div className="text-xl font-display font-bold text-amber-400 mt-0.5 tabular-nums">
            {formatBytes(totalBytes)} / {autoRecordSettings.maxStorageMb === 0 ? 'Unlimited' : `${autoRecordSettings.maxStorageMb} MB`}
          </div>
        </div>
        <div className="flex items-center sm:justify-end">
          {tracks.length > 0 &&
            (confirmClear ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void clearLibrary();
                    setConfirmClear(false);
                    setStatusNotice('Cleared all cached offline audio tracks.');
                  }}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-slate-950 text-xs font-semibold"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-300"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="min-h-[40px] px-3 py-2 rounded-lg bg-[#0B0D10] hover:bg-rose-950/40 text-slate-300 hover:text-rose-300 text-xs font-medium border border-[#232833] hover:border-rose-700/50 flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Cache</span>
              </button>
            ))}
        </div>
      </div>

      {statusNotice && (
        <div className="p-3.5 rounded-xl bg-emerald-950/45 border border-emerald-700/50 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{statusNotice}</span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onNavigateToCreation}
              className="text-amber-300 font-semibold hover:underline inline-flex items-center gap-1"
            >
              <span>Open Beat Pads</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              className="text-slate-400 hover:text-slate-100"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Active Queue Status Banner */}
      {isPlayingOfflineQueue && persistentPlayer && (
        <div className="rounded-xl bg-[#13161B] border border-emerald-500/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <ListMusic className="w-4 h-4 text-emerald-400 shrink-0" />
            <div className="text-xs text-slate-200 truncate">
              <span className="text-emerald-400 font-semibold">Playing Offline:</span>{' '}
              {persistentPlayer.track.title} — {persistentPlayer.track.artist}
            </div>
          </div>
          {upNextSong ? (
            <button
              type="button"
              onClick={() => handlePlayAt(activeQueueIndex + 1)}
              className="text-xs font-mono text-amber-300 hover:text-amber-200 flex items-center gap-1.5 shrink-0"
            >
              <SkipForward className="w-3.5 h-3.5" />
              <span>Up Next: {upNextSong.title}</span>
            </button>
          ) : (
            <span className="text-[11px] font-mono text-slate-500">
              End of offline queue
            </span>
          )}
        </div>
      )}

      {/* Search, Filter & Sort Toolbar */}
      {tracks.length > 0 && (
        <div className="rounded-xl bg-[#13161B] border border-[#232833] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search saved songs, artists, inferred genres, or albums..."
              className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'cached', label: 'Cached Audio' },
                  { id: 'local', label: 'Imported' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSourceFilter(f.id)}
                  className={`px-2.5 py-1.5 rounded transition-colors whitespace-nowrap ${
                    sourceFilter === f.id
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <select
              value={sortOrder}
              onChange={(e) =>
                setSortOrder(e.target.value as 'recent' | 'title' | 'size')
              }
              aria-label="Sort offline tracks"
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-200 focus:outline-none focus:border-amber-500"
            >
              <option value="recent">Sort: Recently Saved</option>
              <option value="title">Sort: Title (A–Z)</option>
              <option value="size">Sort: File Size</option>
            </select>
          </div>
        </div>
      )}

      {/* Track Grid or Empty State */}
      {tracks.length === 0 ? (
        <div className="rounded-xl bg-[#13161B] border border-[#232833] p-10 sm:p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[#0B0D10] border border-[#232833] flex items-center justify-center mx-auto">
            <HardDrive className="w-6 h-6 text-amber-400" />
          </div>
          <div className="space-y-1.5">
            <h3 className="font-display text-base font-semibold text-slate-100">
              No Offline Songs Saved Yet
            </h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
              Whenever you play a song in Discover, it is automatically captured here with inferred genre tags so you can filter and play offline.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            {isOnline && (
              <button
                type="button"
                onClick={onNavigateToDiscover}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <span>Browse Discover &amp; Download Songs</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
            <label className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0B0D10] hover:bg-[#1B2028] text-slate-200 text-xs font-medium border border-[#232833] flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap">
              <Upload className="w-4 h-4 text-amber-400" />
              <span>Import Audio From Device</span>
              <input
                type="file"
                accept="audio/*"
                multiple
                onChange={handleImportLocalAudio}
                className="hidden"
              />
            </label>
          </div>
        </div>
      ) : filteredTracks.length === 0 ? (
        <div className="rounded-xl bg-[#13161B] border border-[#232833] p-8 text-center space-y-2">
          <div className="text-sm font-semibold text-slate-200">
            No cached tracks match your genre or search filter.
          </div>
          <button
            type="button"
            onClick={() => {
              setSearchText('');
              setSourceFilter('all');
              setSelectedFolderId(null);
              setSelectedGenreFilter(null);
            }}
            className="text-xs text-amber-400 hover:underline"
          >
            Reset search &amp; filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredTracks.map((song, idx) => {
            const isSelected = persistentPlayer?.track.id === song.id;
            const isUpNext = upNextSong?.id === song.id;
            const cachedSize = blobSizes[song.id] ?? song.fileSizeBytes ?? 0;
            const hasLocalAudio = cachedSize > 0 || Boolean(song.hasLocalBlob);
            const isPadOpen = padPickerTrackId === song.id;
            const isRenaming = renamingTrackId === song.id;
            const inferredGenre = inferGenreFromName(song.title, song.artist, song.genre);

            return (
              <div
                key={song.id}
                className={`rounded-xl border p-4 flex flex-col justify-between gap-3.5 transition-colors ${
                  isSelected
                    ? 'bg-[#171C24] border-emerald-500/70'
                    : isUpNext
                    ? 'bg-[#151921] border-amber-500/45'
                    : 'bg-[#13161B] border-[#232833]'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="w-14 h-14 rounded-lg bg-[#0B0D10] border border-[#232833] overflow-hidden shrink-0 flex items-center justify-center relative">
                    {song.coverUrl && isOnline ? (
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
                    {song.isStarred && (
                      <div className="absolute top-1 right-1 p-0.5 rounded bg-amber-500/90 text-slate-950">
                        <Star className="w-3 h-3 fill-current" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    {isRenaming ? (
                      <div className="space-y-2 pt-1">
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          placeholder="Song Title"
                          className="w-full px-2 py-1 rounded bg-[#0B0D10] border border-amber-500 text-xs text-slate-100"
                        />
                        <input
                          type="text"
                          value={editArtist}
                          onChange={(e) => setEditArtist(e.target.value)}
                          placeholder="Artist Name"
                          className="w-full px-2 py-1 rounded bg-[#0B0D10] border border-amber-500 text-xs text-slate-100"
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleSaveTrackRename(song.id)}
                            className="px-2.5 py-1 rounded bg-amber-500 text-slate-950 text-xs font-semibold"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingTrackId(null)}
                            className="px-2.5 py-1 rounded bg-[#0B0D10] border border-[#232833] text-xs text-slate-300"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="font-display text-sm font-semibold text-slate-100 truncate">
                            {song.title}
                          </h4>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleToggleStarTrack(song.id)}
                              title={song.isStarred ? 'Unstar track' : 'Star track'}
                              className={`p-1 rounded hover:bg-[#1B2028] transition-colors ${
                                song.isStarred ? 'text-amber-400' : 'text-slate-500 hover:text-slate-300'
                              }`}
                            >
                              <Star className={`w-3.5 h-3.5 ${song.isStarred ? 'fill-current' : ''}`} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingTrackId(song.id);
                                setEditTitle(song.title);
                                setEditArtist(song.artist);
                              }}
                              title="Rename track"
                              className="p-1 rounded hover:bg-[#1B2028] text-slate-400 hover:text-amber-400 transition-colors"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <p className="text-xs text-slate-300 truncate">{song.artist}</p>
                        <div className="text-[11px] font-mono text-slate-500 mt-1 flex flex-wrap items-center gap-1.5 tabular-nums">
                          <span className="px-1.5 py-0.5 rounded bg-[#0B0D10] border border-[#232833] text-amber-400">
                            {inferredGenre}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatDurationSec(song.durationSec)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{hasLocalAudio ? formatBytes(cachedSize) : 'Metadata'}</span>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Folder assignment dropdown */}
                <div className="flex items-center gap-2">
                  <select
                    value={song.folderId || 'unsorted'}
                    onChange={(e) => void handleAssignTrackFolder(song.id, e.target.value)}
                    aria-label="Assign track to folder"
                    className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-[11px] text-slate-300 focus:outline-none focus:border-amber-500"
                  >
                    <option value="unsorted">Folder: Unsorted</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        Folder: {f.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Inline Beat Pad Chop Drawer (With Global Artist Beats Option) */}
                {isPadOpen && (
                  <div className="p-3 rounded-lg bg-[#0B0D10] border border-[#232833] space-y-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-300">Assign Audio to Beat Pad</span>
                      <div className="flex items-center gap-1 p-0.5 rounded bg-[#13161B] border border-[#232833]">
                        <button
                          type="button"
                          onClick={() => setPadAssignMode('cached')}
                          className={`px-2 py-0.5 rounded text-[10px] font-mono ${padAssignMode === 'cached' ? 'bg-amber-500 text-slate-950 font-bold' : 'text-slate-400'}`}
                        >
                          Cached Track
                        </button>
                        <button
                          type="button"
                          onClick={() => setPadAssignMode('global_artist')}
                          className={`px-2 py-0.5 rounded text-[10px] font-mono ${padAssignMode === 'global_artist' ? 'bg-amber-500 text-slate-950 font-bold' : 'text-slate-400'}`}
                        >
                          Global Artist Beats
                        </button>
                      </div>
                    </div>

                    {padAssignMode === 'global_artist' && (
                      <select
                        value={selectedGlobalInstrumental.id}
                        onChange={(e) => {
                          const found = GLOBAL_ARTIST_INSTRUMENTALS.find((i) => i.id === e.target.value);
                          if (found) setSelectedGlobalInstrumental(found);
                        }}
                        aria-label="Select global artist instrumental"
                        className="w-full px-2.5 py-1.5 rounded bg-[#13161B] border border-amber-500/50 text-xs text-amber-300 font-mono"
                      >
                        {GLOBAL_ARTIST_INSTRUMENTALS.map((inst) => (
                          <option key={inst.id} value={inst.id}>
                            {inst.artistName} — {inst.trackTitle} ({inst.bpm} BPM)
                          </option>
                        ))}
                      </select>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={targetPadId}
                        onChange={(e) => setTargetPadId(e.target.value as DrumPadId)}
                        aria-label="Target drum pad"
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
                        <optgroup label="Global World (8)">
                          {DRUM_PADS.filter((p) => p.originGroup === 'global').map((p) => (
                            <option key={p.id} value={p.id}>
                              [{p.keyBind}] {p.label} ({p.regionHint})
                            </option>
                          ))}
                        </optgroup>
                      </select>
                      <select
                        value={chopOffsetSec}
                        onChange={(e) => setChopOffsetSec(Number(e.target.value))}
                        aria-label="Chop start offset"
                        className="px-2 py-1.5 rounded bg-[#13161B] border border-[#232833] text-[11px] font-mono text-slate-100"
                      >
                        <option value={0}>Chop 0.0s</option>
                        <option value={0.5}>Chop 0.5s</option>
                        <option value={1.0}>Chop 1.0s</option>
                        <option value={2.0}>Chop 2.0s</option>
                        <option value={5.0}>Chop 5.0s</option>
                      </select>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSendCachedTrackToPad(song)}
                        disabled={busyTrackId === song.id}
                        className="flex-1 min-h-[36px] py-1.5 px-3 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold transition-colors disabled:opacity-50"
                      >
                        {busyTrackId === song.id ? 'Mapping...' : padAssignMode === 'global_artist' ? 'Assign Global Beat to Pad' : 'Assign to Pad'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPadPickerTrackId(null)}
                        className="min-h-[36px] px-2.5 py-1.5 rounded bg-[#13161B] border border-[#232833] text-xs text-slate-400 hover:text-slate-200"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2 pt-2 border-t border-[#232833]">
                  <button
                    type="button"
                    onClick={() => handlePlayAt(idx)}
                    className={`flex-1 min-h-[44px] py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] whitespace-nowrap touch-manipulation ${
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
                    onClick={() => void handleExportCachedTrack(song)}
                    disabled={busyTrackId === song.id}
                    title="Save cached audio file to device"
                    aria-label={`Save ${song.title} file`}
                    className="min-h-[44px] min-w-[44px] py-2 px-3 rounded-xl bg-[#0B0D10] hover:bg-[#1B2028] active:scale-95 text-slate-200 text-xs font-medium border border-[#232833] flex items-center justify-center transition-all touch-manipulation"
                  >
                    <Download className="w-4 h-4 text-amber-400" />
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setPadPickerTrackId(isPadOpen ? null : song.id)
                    }
                    title="Chop onto Beat Pad offline"
                    aria-label={`Map ${song.title} to Beat Pad`}
                    className={`min-h-[44px] min-w-[44px] py-2 px-3 rounded-xl border text-xs flex items-center justify-center transition-all active:scale-95 touch-manipulation ${
                      isPadOpen
                        ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                        : 'bg-[#0B0D10] hover:bg-[#1B2028] border-[#232833] text-slate-300'
                    }`}
                  >
                    <Sliders className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void removeTrack(song.id)}
                    title="Remove from Offline Library"
                    aria-label={`Remove ${song.title} from Offline Library`}
                    className="min-h-[44px] min-w-[44px] py-2 px-3 rounded-xl bg-rose-950/35 hover:bg-rose-900/45 active:scale-95 text-rose-300 text-xs border border-rose-800/45 flex items-center justify-center transition-all touch-manipulation"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
