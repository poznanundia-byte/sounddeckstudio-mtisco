import { type OfflineLibraryTrack } from '../types/discoverPlayer';

const DB_NAME = 'sounddeck_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'audio_blobs';
export const OFFLINE_LIBRARY_STORAGE_KEY = 'sounddeck_offline_library_songs';
export const OFFLINE_LIBRARY_EVENT = 'sounddeck-offline-library-updated';

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open offline DB'));
  });
}

export async function saveOfflineAudioBlob(trackId: string, blob: Blob): Promise<boolean> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(blob, trackId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function getOfflineAudioBlob(trackId: string): Promise<Blob | null> {
  try {
    const db = await openOfflineDb();
    const result = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(trackId);
      req.onsuccess = () => resolve((req.result as Blob | undefined) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

export async function getAllOfflineBlobSizes(): Promise<Record<string, number>> {
  try {
    const db = await openOfflineDb();
    const map: Record<string, number> = {};
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          const val = cursor.value as Blob | undefined;
          if (val && typeof val.size === 'number') {
            map[String(cursor.key)] = val.size;
          }
          cursor.continue();
        } else {
          resolve();
        }
      };
      req.onerror = () => reject(req.error);
    });
    db.close();
    return map;
  } catch {
    return {};
  }
}

export async function deleteOfflineAudioBlob(trackId: string): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(trackId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore cleanup failure
  }
}

export async function clearOfflineAudioBlobs(): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore cleanup failure
  }
}

export function formatDownloadedAtTimestamp(ms = Date.now()): string {
  const date = new Date(ms);
  return (
    date.toLocaleDateString() +
    ' ' +
    date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );
}

export function normalizeOfflineLibraryTrack(raw: unknown): OfflineLibraryTrack | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === 'string' ? item.id.trim() : '';
  if (!id) return null;

  const savedAtMs =
    typeof item.savedAtMs === 'number' && Number.isFinite(item.savedAtMs)
      ? item.savedAtMs
      : undefined;
  const downloadedAt =
    typeof item.downloadedAt === 'string' && item.downloadedAt.trim()
      ? item.downloadedAt
      : formatDownloadedAtTimestamp(savedAtMs ?? Date.now());
  const fileSizeBytes =
    typeof item.fileSizeBytes === 'number' && Number.isFinite(item.fileSizeBytes)
      ? item.fileSizeBytes
      : typeof item.fileSize === 'number' && Number.isFinite(item.fileSize)
      ? item.fileSize
      : undefined;

  return {
    ...(item as unknown as OfflineLibraryTrack),
    id,
    title: typeof item.title === 'string' && item.title.trim() ? item.title : 'Untitled Track',
    artist: typeof item.artist === 'string' && item.artist.trim() ? item.artist : 'Unknown Artist',
    album: typeof item.album === 'string' && item.album.trim() ? item.album : 'SoundDeck Offline Audio',
    genre: typeof item.genre === 'string' && item.genre.trim() ? item.genre : 'Music',
    durationSec:
      typeof item.durationSec === 'number' && Number.isFinite(item.durationSec)
        ? item.durationSec
        : 180,
    coverUrl: typeof item.coverUrl === 'string' ? item.coverUrl : '',
    downloadedAt,
    savedAtMs,
    source: typeof item.source === 'string' && item.source.trim() ? item.source : 'global',
    fileSizeBytes,
    hasLocalBlob:
      typeof item.hasLocalBlob === 'boolean'
        ? item.hasLocalBlob
        : item.source === 'virtual_dj_crate' || Boolean(fileSizeBytes),
  };
}

export function readOfflineLibraryMetadata(): OfflineLibraryTrack[] {
  try {
    const raw = localStorage.getItem(OFFLINE_LIBRARY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry) => normalizeOfflineLibraryTrack(entry))
      .filter((entry): entry is OfflineLibraryTrack => entry !== null);
  } catch {
    return [];
  }
}

export function writeOfflineLibraryMetadata(tracks: OfflineLibraryTrack[]): void {
  const normalized = tracks
    .map((entry) => normalizeOfflineLibraryTrack(entry))
    .filter((entry): entry is OfflineLibraryTrack => entry !== null);
  try {
    localStorage.setItem(OFFLINE_LIBRARY_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore quota errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OFFLINE_LIBRARY_EVENT, { detail: normalized }));
  }
}

function inferFormatFromMime(mime?: string): string {
  if (!mime) return 'mp3';
  const lower = mime.toLowerCase();
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('ogg') || lower.includes('opus')) return 'ogg';
  if (lower.includes('mp4') || lower.includes('m4a') || lower.includes('aac')) return 'm4a';
  if (lower.includes('flac')) return 'flac';
  if (lower.includes('webm')) return 'webm';
  return 'mp3';
}

export async function saveTrackToOfflineLibraryDb(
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
): Promise<OfflineLibraryTrack[]> {
  const savedToIndexedDb = await saveOfflineAudioBlob(track.id, blob);
  const now = Date.now();
  const newRecord: OfflineLibraryTrack = {
    id: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album || 'SoundDeck Offline Audio',
    genre: track.genre || 'Music',
    durationSec: track.durationSec || 180,
    coverUrl: track.coverUrl || '',
    downloadedAt: formatDownloadedAtTimestamp(now),
    savedAtMs: now,
    source: track.source || 'global',
    previewUrl: track.previewUrl || undefined,
    fullAudioUrl: resolvedFullUrl || track.fullAudioUrl || undefined,
    youtubeVideoId: track.youtubeVideoId,
    soundcloudPermalink: track.soundcloudPermalink,
    soundcloudTrackId: track.soundcloudTrackId,
    mdundoTrackId: track.mdundoTrackId,
    mdundoSongPageUrl: track.mdundoSongPageUrl,
    hasLocalBlob: savedToIndexedDb,
    fileSizeBytes: blob.size,
    mimeType: blob.type || 'audio/mpeg',
    format: track.format || inferFormatFromMime(blob.type),
  };

  const existing = readOfflineLibraryMetadata();
  const next = [newRecord, ...existing.filter((item) => item.id !== track.id)];
  writeOfflineLibraryMetadata(next);
  return next;
}
