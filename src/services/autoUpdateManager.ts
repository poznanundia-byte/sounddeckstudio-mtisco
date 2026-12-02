import { getAppShellCacheUrls, resolveApiUrl } from './apiClient';
import { audioBufferToWavBlob } from '../audio/studioAudio';
import {
  saveOfflineAudioBlob,
  readOfflineLibraryMetadata,
  writeOfflineLibraryMetadata,
  formatDownloadedAtTimestamp,
} from '../audio/offlineLibraryDb';

interface AppVersionPayload {
  buildId?: string;
  version?: string;
  updatedAt?: number;
}

const APPLIED_BUILD_KEY = 'sounddeck_applied_build_id';
const CONTROLLER_RELOAD_TS_KEY = 'sounddeck_sw_reload_ts';

let watcherStarted = false;
let baselineBuildId: string | null = null;
let reloadScheduled = false;

/**
 * Aggressive background caching strategy for Virtual DJ console crate samples
 * ensuring core tracks are fully pre-rendered and saved in IndexedDB immediately
 * after app installation on mobile, tablet, or laptop devices.
 */
export async function cacheVirtualDjConsoleSamplesBg(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const { CLUB_CRATE_TRACKS, renderCrateTrackBuffer } = await import('../audio/virtualDjEngine');

    const coreCrateTracks = CLUB_CRATE_TRACKS.slice(0, 4);
    let libraryUpdated = false;
    const existingList = readOfflineLibraryMetadata();

    for (const track of coreCrateTracks) {
      try {
        const found = existingList.find((item) => item.id === track.id);
        if (!found) {
          const buffer = await renderCrateTrackBuffer(track);
          const wavBlob = audioBufferToWavBlob(buffer);
          const savedToIndexedDb = await saveOfflineAudioBlob(track.id, wavBlob);
          const now = Date.now();

          existingList.unshift({
            id: track.id,
            title: track.title,
            artist: track.artist,
            album: 'Virtual DJ Core Crate',
            genre: track.genre || 'Club DJ',
            durationSec: track.durationSec || 180,
            coverUrl: '',
            downloadedAt: formatDownloadedAtTimestamp(now),
            savedAtMs: now,
            source: 'virtual_dj_crate',
            hasLocalBlob: savedToIndexedDb,
            fileSizeBytes: wavBlob.size,
            mimeType: 'audio/wav',
            format: 'wav',
          });
          libraryUpdated = true;
        }
      } catch {
        // Individual crate track cache failure tolerated silently
      }
    }

    if (libraryUpdated) {
      writeOfflineLibraryMetadata(existingList);
    }
  } catch {
    // Virtual DJ background caching deferred
  }
}

export async function refreshAppShellCache(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    await caches.delete('sounddeck-app-shell');
    const cache = await caches.open('sounddeck-app-shell');
    const urls = getAppShellCacheUrls();
    await Promise.all(
      urls.map(async (url) => {
        try {
          const response = await fetch(url, { cache: 'reload' });
          if (response.ok) {
            await cache.put(url, response.clone());
          }
        } catch {
          // Ignore individual asset failure when offline
        }
      })
    );

    // Trigger aggressive Virtual DJ sample background caching immediately
    void cacheVirtualDjConsoleSamplesBg();
  } catch {
    // Cache Storage unavailable
  }
}

function triggerSafeAutoReload(nextBuildId: string): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(APPLIED_BUILD_KEY, nextBuildId);
  } catch {
    // Ignore storage errors
  }
  // Keep the app completely still - never forcibly reload the webpage during user sessions
}

export async function checkAndApplyAppUpdate(
  getSwRegistration: () => ServiceWorkerRegistration | null
): Promise<boolean> {
  if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return false;
  }

  try {
    const reg = getSwRegistration();
    if (reg) {
      await reg.update().catch(() => undefined);
    }

    const res = await fetch(resolveApiUrl('/api/app/version'), {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-cache',
      },
    });

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !contentType.includes('application/json')) {
      return false;
    }

    const payload = (await res.json()) as AppVersionPayload;
    const nextBuildId = (payload.buildId || '').trim();
    if (!nextBuildId) return false;

    if (!baselineBuildId) {
      baselineBuildId = nextBuildId;
      try {
        sessionStorage.setItem(APPLIED_BUILD_KEY, nextBuildId);
      } catch {
        // Ignore storage errors
      }
      return false;
    }

    if (nextBuildId !== baselineBuildId) {
      await refreshAppShellCache();
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      triggerSafeAutoReload(nextBuildId);
      return true;
    }
  } catch {
    // Network unreachable or server restarting
  }

  return false;
}

export function startAutoUpdateWatcher(
  getSwRegistration: () => ServiceWorkerRegistration | null
): void {
  if (typeof window === 'undefined' || watcherStarted) return;
  watcherStarted = true;

  // Initial version check shortly after startup (lightweight metadata check only)
  window.setTimeout(() => {
    void checkAndApplyAppUpdate(getSwRegistration);
  }, 2500);

  // Periodic background check every 45s while app is open
  window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      void checkAndApplyAppUpdate(getSwRegistration);
    }
  }, 45_000);

  // Instant update check when user switches back to the app/tab or reconnects
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void checkAndApplyAppUpdate(getSwRegistration);
    }
  });

  window.addEventListener('online', () => {
    void checkAndApplyAppUpdate(getSwRegistration);
  });

  // Refresh app shell cache quietly in the background without interrupting or reloading the app
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      void refreshAppShellCache();
    });
  }
}
