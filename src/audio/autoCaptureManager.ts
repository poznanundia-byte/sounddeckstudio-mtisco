import { useCallback, useEffect, useState } from 'react';
import { ensureStudioAudioResumed, getAudioContext } from './studioAudio';
import {
  detectActualAudioExtension,
  encodeAudioBufferToMp3Blob,
  encodeAudioBufferToWavBlob,
  isValidAudioBlobForExtension,
  triggerFileDownload,
} from './exportEncoders';
import {
  getOfflineAudioBlob,
  saveTrackToOfflineLibraryDb,
} from './offlineLibraryDb';
import {
  getCachedBackendAvailability,
  resolveApiUrl,
} from '../services/apiClient';
import { getBotProtectionHeaders } from '../services/recaptchaSecurity';
import type { GlobalSearchTrack } from '../types/discoverPlayer';

const AUTO_RECORD_OFFLINE_KEY = 'sounddeck_auto_record_offline';
const AUTO_EXPORT_PC_KEY = 'sounddeck_auto_download_pc';
const AUTO_RECORD_FORMAT_KEY = 'sounddeck_auto_record_format';
const AUTO_SYNC_ENABLED_KEY = 'sounddeck_auto_sync_enabled';
const AUTO_PURGE_MAX_MB_KEY = 'sounddeck_auto_purge_max_mb';
const AUTO_RECORD_SETTINGS_EVENT = 'sounddeck-autorecord-settings-changed';

export type AutoRecordFormat = 'mp3' | 'wav' | 'ogg' | 'm4a';

export const AUTO_RECORD_FORMAT_OPTIONS: Array<{
  id: AutoRecordFormat;
  label: string;
  badge: string;
  hint: string;
}> = [
  { id: 'mp3', label: 'MP3', badge: '320k CBR', hint: 'Universal · All Phones & Players' },
  { id: 'wav', label: 'WAV', badge: 'Lossless PCM', hint: 'Studio Uncompressed Audio' },
  { id: 'm4a', label: 'M4A', badge: 'AAC', hint: 'iPhone · iPad · Android Ready' },
  { id: 'ogg', label: 'OGG', badge: 'Vorbis', hint: 'Compact Open Audio' },
];

export interface AutoRecordSettings {
  autoRecordToOffline: boolean;
  autoExportToPc: boolean;
  captureFormat: AutoRecordFormat;
  autoSyncEnabled: boolean;
  maxStorageMb: number;
}

function normalizeCaptureFormat(raw: string | null): AutoRecordFormat {
  if (raw === 'wav' || raw === 'ogg' || raw === 'm4a' || raw === 'mp3') {
    return raw;
  }
  return 'mp3';
}

export function getAutoRecordSettings(): AutoRecordSettings {
  if (typeof window === 'undefined') {
    return { autoRecordToOffline: true, autoExportToPc: false, captureFormat: 'mp3', autoSyncEnabled: false, maxStorageMb: 250 };
  }
  try {
    const rawOffline = localStorage.getItem(AUTO_RECORD_OFFLINE_KEY);
    const rawPc = localStorage.getItem(AUTO_EXPORT_PC_KEY);
    const rawFormat = localStorage.getItem(AUTO_RECORD_FORMAT_KEY);
    const rawSync = localStorage.getItem(AUTO_SYNC_ENABLED_KEY);
    const rawPurge = localStorage.getItem(AUTO_PURGE_MAX_MB_KEY);
    const parsedMb = rawPurge !== null ? Number(rawPurge) : 250;
    return {
      autoRecordToOffline: rawOffline === null ? true : rawOffline === 'true',
      autoExportToPc: rawPc === null ? false : rawPc === 'true',
      captureFormat: normalizeCaptureFormat(rawFormat),
      autoSyncEnabled: rawSync === 'true',
      maxStorageMb: Number.isFinite(parsedMb) && parsedMb >= 0 ? parsedMb : 250,
    };
  } catch {
    return { autoRecordToOffline: true, autoExportToPc: false, captureFormat: 'mp3', autoSyncEnabled: false, maxStorageMb: 250 };
  }
}

export function setAutoRecordSettings(partial: Partial<AutoRecordSettings>): AutoRecordSettings {
  const current = getAutoRecordSettings();
  const next: AutoRecordSettings = {
    autoRecordToOffline:
      typeof partial.autoRecordToOffline === 'boolean'
        ? partial.autoRecordToOffline
        : current.autoRecordToOffline,
    autoExportToPc:
      typeof partial.autoExportToPc === 'boolean'
        ? partial.autoExportToPc
        : current.autoExportToPc,
    captureFormat:
      partial.captureFormat !== undefined
        ? normalizeCaptureFormat(partial.captureFormat)
        : current.captureFormat,
    autoSyncEnabled:
      typeof partial.autoSyncEnabled === 'boolean'
        ? partial.autoSyncEnabled
        : current.autoSyncEnabled,
    maxStorageMb:
      typeof partial.maxStorageMb === 'number' && Number.isFinite(partial.maxStorageMb) && partial.maxStorageMb >= 0
        ? partial.maxStorageMb
        : current.maxStorageMb,
  };
  try {
    localStorage.setItem(AUTO_RECORD_OFFLINE_KEY, String(next.autoRecordToOffline));
    localStorage.setItem(AUTO_EXPORT_PC_KEY, String(next.autoExportToPc));
    localStorage.setItem(AUTO_RECORD_FORMAT_KEY, next.captureFormat);
    localStorage.setItem(AUTO_SYNC_ENABLED_KEY, String(next.autoSyncEnabled));
    localStorage.setItem(AUTO_PURGE_MAX_MB_KEY, String(next.maxStorageMb));
  } catch {
    // ignore storage quota errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUTO_RECORD_SETTINGS_EVENT, { detail: next }));
  }
  return next;
}

export function useAutoRecordSettings(): [
  AutoRecordSettings,
  (partial: Partial<AutoRecordSettings>) => void
] {
  const [settings, setSettings] = useState<AutoRecordSettings>(() => getAutoRecordSettings());

  useEffect(() => {
    const onCustom = (e: Event) => {
      const custom = e as CustomEvent<AutoRecordSettings>;
      if (custom.detail) {
        setSettings(custom.detail);
      } else {
        setSettings(getAutoRecordSettings());
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (
        e.key === AUTO_RECORD_OFFLINE_KEY ||
        e.key === AUTO_EXPORT_PC_KEY ||
        e.key === AUTO_RECORD_FORMAT_KEY
      ) {
        setSettings(getAutoRecordSettings());
      }
    };
    window.addEventListener(AUTO_RECORD_SETTINGS_EVENT, onCustom);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(AUTO_RECORD_SETTINGS_EVENT, onCustom);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const updateSettings = useCallback((partial: Partial<AutoRecordSettings>) => {
    const updated = setAutoRecordSettings(partial);
    setSettings(updated);
  }, []);

  return [settings, updateSettings];
}

export function getBestMediaRecorderMimeType(): string | undefined {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return undefined;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // ignore unsupported check
    }
  }
  return undefined;
}

export function buildCleanAudioFilename(
  title: string,
  artist: string,
  ext: AutoRecordFormat = 'mp3'
): string {
  const cleanPart = (val: string, fallback: string) =>
    val
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60) || fallback;

  const t = cleanPart(title, 'SoundDeck Track');
  const a = cleanPart(artist, '');
  return a ? `${t} - ${a}.${ext}` : `${t}.${ext}`;
}

export function canShareAudioFiles(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  return typeof File !== 'undefined';
}

export async function saveOrShareAudioBlob(
  blob: Blob,
  fileName: string,
  preferShareSheet = false
): Promise<'shared' | 'downloaded'> {
  if (preferShareSheet && canShareAudioFiles()) {
    try {
      const mime =
        blob.type ||
        (fileName.endsWith('.wav')
          ? 'audio/wav'
          : fileName.endsWith('.ogg')
          ? 'audio/ogg'
          : fileName.endsWith('.m4a')
          ? 'audio/mp4'
          : 'audio/mpeg');
      const file = new File([blob], fileName, { type: mime });
      const navWithCanShare = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean;
      };
      if (!navWithCanShare.canShare || navWithCanShare.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: fileName.replace(/\.[^.]+$/, ''),
        });
        return 'shared';
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'shared';
      }
      // Fall back to direct file download if Web Share rejects
    }
  }
  triggerFileDownload(blob, fileName);
  return 'downloaded';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read recorded blob'));
    reader.readAsDataURL(blob);
  });
}

async function transcodeBlobViaServer(
  inputBlob: Blob,
  targetFormat: AutoRecordFormat,
  title: string,
  artist: string
): Promise<{ blob: Blob; durationSec: number } | null> {
  if (getCachedBackendAvailability() === false || inputBlob.size < 1024) {
    return null;
  }
  try {
    const audioBase64 = await blobToBase64(inputBlob);
    if (audioBase64.length < 512) return null;
    const shieldHeaders = await getBotProtectionHeaders('audio_convert_capture').catch(() => ({}));
    const convRes = await fetch(resolveApiUrl('/api/audio/convert'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...shieldHeaders },
      body: JSON.stringify({
        audioBase64,
        mimeType: inputBlob.type || 'audio/webm',
        title,
        artist,
        quality: '320k',
        format: targetFormat,
      }),
    });
    const cType = (convRes.headers.get('content-type') || '').toLowerCase();
    if (convRes.ok && !cType.includes('text/html') && !cType.includes('application/json')) {
      const cand = await convRes.blob();
      if (await isValidAudioBlobForExtension(cand, targetFormat)) {
        const durHeader = Number(convRes.headers.get('X-Audio-Duration-Sec') || '0');
        return { blob: cand, durationSec: durHeader };
      }
    }
  } catch {
    // fall through to browser-native conversion
  }
  return null;
}

async function transcodeBlobInBrowser(
  inputBlob: Blob,
  targetFormat: AutoRecordFormat
): Promise<{ blob: Blob; actualFormat: AutoRecordFormat; durationSec: number } | null> {
  try {
    const existingFormat = await detectActualAudioExtension(inputBlob);
    if (existingFormat && existingFormat === targetFormat && inputBlob.size >= 2048) {
      return { blob: inputBlob, actualFormat: existingFormat, durationSec: 0 };
    }

    await ensureStudioAudioResumed();
    const ctx = getAudioContext();
    const arrayBuf = await inputBlob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
    if (!decoded || decoded.duration < 0.2) return null;
    const durationSec = Math.round(decoded.duration);

    if (targetFormat === 'wav') {
      return {
        blob: encodeAudioBufferToWavBlob(decoded, 16),
        actualFormat: 'wav',
        durationSec,
      };
    }
    if (targetFormat === 'mp3') {
      return {
        blob: encodeAudioBufferToMp3Blob(decoded, 192),
        actualFormat: 'mp3',
        durationSec,
      };
    }

    // For OGG/M4A if server FFmpeg was unavailable: try WAV lossless universal fallback if native isn't ogg/m4a
    if (existingFormat === 'ogg' || existingFormat === 'm4a') {
      return { blob: inputBlob, actualFormat: existingFormat, durationSec };
    }
    return {
      blob: encodeAudioBufferToMp3Blob(decoded, 192),
      actualFormat: 'mp3',
      durationSec,
    };
  } catch {
    const existingFormat = await detectActualAudioExtension(inputBlob);
    if (existingFormat && inputBlob.size >= 2048) {
      return { blob: inputBlob, actualFormat: existingFormat, durationSec: 0 };
    }
    return null;
  }
}

export type CaptureProgressStage =
  | 'resolving'
  | 'encoding'
  | 'saving_idb'
  | 'exporting';

export interface AutoCaptureFinalizeParams {
  track: GlobalSearchTrack;
  mode: 'preview' | 'full';
  recordedBlob?: Blob | null;
  recordedDurationSec?: number;
  autoSaveOffline: boolean;
  autoExportPc: boolean;
  format?: AutoRecordFormat;
  forceSave?: boolean;
  preferRecordedBlob?: boolean;
  onProgress?: (stage: CaptureProgressStage, message: string) => void;
}

export interface AutoCaptureFinalizeResult {
  status: 'saved' | 'skipped' | 'failed';
  savedToOffline: boolean;
  exportedToPc: boolean;
  blob?: Blob;
  fileName?: string;
  format?: AutoRecordFormat;
  sourceMethod?: string;
  durationSec?: number;
  reason?: string;
}

// Track IDs already exported automatically this session per format so Repeat doesn't spam Downloads
const exportedToPcSessionIds = new Set<string>();

export async function finalizeAutoCapturedTrack(
  params: AutoCaptureFinalizeParams
): Promise<AutoCaptureFinalizeResult> {
  const {
    track,
    mode,
    recordedBlob,
    recordedDurationSec = 0,
    autoSaveOffline,
    autoExportPc,
    forceSave = false,
    preferRecordedBlob = false,
    onProgress,
  } = params;

  const targetFormat: AutoRecordFormat = params.format || getAutoRecordSettings().captureFormat;
  const formatLabel = targetFormat.toUpperCase();

  if (!autoSaveOffline && !autoExportPc && !forceSave) {
    return { status: 'skipped', savedToOffline: false, exportedToPc: false, reason: 'Disabled' };
  }

  const backendUp = getCachedBackendAvailability() !== false;
  const sessionKey = `${track.id}::${mode}::${targetFormat}`;

  // 1. Check if verified offline audio already exists in IndexedDB
  if (!preferRecordedBlob) {
    try {
      onProgress?.('resolving', `Checking Offline Library for "${track.title}"...`);
      const existing = await getOfflineAudioBlob(track.id);
      if (existing && existing.size >= 4096) {
        const existingExt = await detectActualAudioExtension(existing);
        const isExistingFullEnough =
          mode === 'preview' ||
          track.source === 'catalog' ||
          existing.size >= 600_000;

        if (existingExt && isExistingFullEnough) {
          let usableBlob: Blob | null = null;
          let usableExt: AutoRecordFormat = existingExt;

          if (existingExt === targetFormat) {
            usableBlob = existing;
          } else {
            onProgress?.('encoding', `Converting cached song to .${formatLabel}...`);
            const serverConv = await transcodeBlobViaServer(existing, targetFormat, track.title, track.artist);
            if (serverConv) {
              usableBlob = serverConv.blob;
              usableExt = targetFormat;
            } else {
              const browserConv = await transcodeBlobInBrowser(existing, targetFormat);
              if (browserConv) {
                usableBlob = browserConv.blob;
                usableExt = browserConv.actualFormat;
              }
            }
          }

          if (usableBlob) {
            const fileName = buildCleanAudioFilename(track.title, track.artist, usableExt);
            if (usableExt !== existingExt) {
              await saveTrackToOfflineLibraryDb(
                { ...track, format: usableExt },
                usableBlob,
                track.fullAudioUrl || undefined
              );
            }
            let didExport = false;
            if ((autoExportPc || forceSave) && (forceSave || !exportedToPcSessionIds.has(sessionKey))) {
              onProgress?.('exporting', `Downloading .${usableExt.toUpperCase()} to device...`);
              triggerFileDownload(usableBlob, fileName);
              exportedToPcSessionIds.add(sessionKey);
              didExport = true;
            }
            return {
              status: 'saved',
              savedToOffline: true,
              exportedToPc: didExport,
              blob: usableBlob,
              fileName,
              format: usableExt,
              sourceMethod: 'offline_cache',
              durationSec: track.durationSec,
            };
          }
        }
      }
    } catch {
      // continue to fresh capture/download
    }
  }

  let finalBlob: Blob | null = null;
  let finalFormat: AutoRecordFormat = targetFormat;
  let finalDurationSec = Math.round(recordedDurationSec || track.durationSec || 0);
  let sourceMethod = 'live_recording';
  let resolvedFullUrl: string | undefined = track.fullAudioUrl || undefined;

  // 2. Priority A: Direct Mdundo studio conversion in requested format when track has mdundoTrackId
  if (!finalBlob && !preferRecordedBlob && backendUp && track.mdundoTrackId) {
    try {
      onProgress?.('resolving', `Capturing verified ${formatLabel} from Mdundo...`);
      const mdundoUrl = resolveApiUrl(
        `/api/mdundo/download/${encodeURIComponent(track.mdundoTrackId)}?format=${encodeURIComponent(
          targetFormat
        )}&quality=320k&title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}`
      );
      const res = await fetch(mdundoUrl);
      const cType = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && !cType.includes('text/html') && !cType.includes('application/json')) {
        const cand = await res.blob();
        if (await isValidAudioBlobForExtension(cand, targetFormat)) {
          finalBlob = cand;
          finalFormat = targetFormat;
          sourceMethod = `mdundo_${targetFormat}`;
          resolvedFullUrl = `/api/mdundo/stream/${encodeURIComponent(track.mdundoTrackId)}`;
          const durHeader = Number(res.headers.get('X-Audio-Duration-Sec') || '0');
          if (durHeader > 0) finalDurationSec = durHeader;
        }
      }
    } catch {
      // fall through
    }
  }

  // 3. Priority B: Omnichannel server full-track resolution (handles YouTube / SoundCloud / Mdundo / remote streams)
  if (
    !finalBlob &&
    !preferRecordedBlob &&
    backendUp &&
    track.source !== 'catalog' &&
    (mode === 'full' || !recordedBlob || recordedBlob.size < 4096) &&
    (track.youtubeVideoId || track.soundcloudTrackId || track.mdundoTrackId || track.fullAudioUrl || track.previewUrl)
  ) {
    try {
      onProgress?.('resolving', `Capturing stream & encoding to ${formatLabel}...`);
      const shieldHeaders = await getBotProtectionHeaders('audio_convert').catch(() => ({}));
      const convRes = await fetch(resolveApiUrl('/api/audio/convert'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...shieldHeaders },
        body: JSON.stringify({
          audioUrl: track.fullAudioUrl || track.previewUrl || '',
          title: track.title,
          artist: track.artist,
          soundcloudTrackId: track.soundcloudTrackId,
          mdundoTrackId: track.mdundoTrackId,
          youtubeVideoId: track.youtubeVideoId,
          quality: '320k',
          format: targetFormat,
        }),
      });
      const cType = (convRes.headers.get('content-type') || '').toLowerCase();
      if (convRes.ok && !cType.includes('text/html') && !cType.includes('application/json')) {
        const cand = await convRes.blob();
        const serverMode = convRes.headers.get('X-Audio-Mode') || 'preview';
        const durHeader = Number(convRes.headers.get('X-Audio-Duration-Sec') || '0');
        const acceptServerFile =
          (mode !== 'full' || serverMode === 'full' || !recordedBlob || recordedBlob.size < 4096) &&
          (await isValidAudioBlobForExtension(cand, targetFormat));
        if (acceptServerFile) {
          finalBlob = cand;
          finalFormat = targetFormat;
          sourceMethod = `server_${convRes.headers.get('X-Audio-Source') || targetFormat}`;
          if (durHeader > 0) finalDurationSec = durHeader;
        }
      }
    } catch {
      // fall through to live MediaRecorder / proxy fallback
    }
  }

  // 4. Priority C: Convert live browser MediaRecorder capture -> requested format via FFmpeg or Web Audio
  if (!finalBlob && recordedBlob && recordedBlob.size >= 1024) {
    onProgress?.('encoding', `Encoding live recording to ${formatLabel}...`);
    const serverTranscoded = await transcodeBlobViaServer(
      recordedBlob,
      targetFormat,
      track.title,
      track.artist
    );
    if (serverTranscoded) {
      finalBlob = serverTranscoded.blob;
      finalFormat = targetFormat;
      sourceMethod = `live_capture_ffmpeg_${targetFormat}`;
      if (serverTranscoded.durationSec > 0) finalDurationSec = serverTranscoded.durationSec;
    }

    if (!finalBlob) {
      const browserConv = await transcodeBlobInBrowser(recordedBlob, targetFormat);
      if (browserConv) {
        finalBlob = browserConv.blob;
        finalFormat = browserConv.actualFormat;
        sourceMethod = `live_capture_browser_${browserConv.actualFormat}`;
        if (browserConv.durationSec > 0) finalDurationSec = browserConv.durationSec;
      }
    }
  }

  // 5. Priority D: Direct client proxy stream fetch + in-browser encode if server converter failed on a streamable URL
  if (!finalBlob && (track.fullAudioUrl || track.previewUrl || track.mdundoTrackId)) {
    try {
      onProgress?.('resolving', `Fetching audio stream directly for ${formatLabel} export...`);
      const streamUrl =
        track.mdundoTrackId && backendUp
          ? resolveApiUrl(`/api/mdundo/stream/${encodeURIComponent(track.mdundoTrackId)}`)
          : track.fullAudioUrl || track.previewUrl || '';
      const isLocal = streamUrl.startsWith('blob:') || streamUrl.startsWith('data:') || streamUrl.startsWith('/');
      const fetchTarget =
        isLocal || !backendUp
          ? streamUrl
          : resolveApiUrl(`/api/discover/preview-proxy?url=${encodeURIComponent(streamUrl)}`);

      if (fetchTarget) {
        const directRes = await fetch(fetchTarget);
        const directType = (directRes.headers.get('content-type') || '').toLowerCase();
        if (directRes.ok && !directType.includes('text/html') && !directType.includes('application/json')) {
          const fetchedBlob = await directRes.blob();
          const serverConv = await transcodeBlobViaServer(fetchedBlob, targetFormat, track.title, track.artist);
          if (serverConv) {
            finalBlob = serverConv.blob;
            finalFormat = targetFormat;
            sourceMethod = `direct_proxy_ffmpeg_${targetFormat}`;
            if (serverConv.durationSec > 0) finalDurationSec = serverConv.durationSec;
          } else {
            const browserConv = await transcodeBlobInBrowser(fetchedBlob, targetFormat);
            if (browserConv) {
              finalBlob = browserConv.blob;
              finalFormat = browserConv.actualFormat;
              sourceMethod = `direct_proxy_browser_${browserConv.actualFormat}`;
              if (browserConv.durationSec > 0) finalDurationSec = browserConv.durationSec;
            }
          }
        }
      }
    } catch {
      // fall through
    }
  }

  if (!finalBlob) {
    return {
      status: 'failed',
      savedToOffline: false,
      exportedToPc: false,
      reason: `Could not capture "${track.title}" as ${formatLabel}. Try letting the track play for a few seconds or tap Record Song.`,
    };
  }

  const detectedExt = (await detectActualAudioExtension(finalBlob)) || finalFormat;
  const fileName = buildCleanAudioFilename(track.title, track.artist, detectedExt);

  let savedToOffline = false;
  if (autoSaveOffline || forceSave) {
    onProgress?.('saving_idb', `Saving .${detectedExt.toUpperCase()} to Offline Library...`);
    await saveTrackToOfflineLibraryDb(
      {
        ...track,
        durationSec: finalDurationSec > 0 ? finalDurationSec : track.durationSec,
        format: detectedExt,
      },
      finalBlob,
      resolvedFullUrl
    );
    savedToOffline = true;
  }

  let exportedToPc = false;
  if ((autoExportPc || forceSave) && (forceSave || !exportedToPcSessionIds.has(sessionKey))) {
    onProgress?.('exporting', `Downloading .${detectedExt.toUpperCase()} to your device...`);
    triggerFileDownload(finalBlob, fileName);
    exportedToPcSessionIds.add(sessionKey);
    exportedToPc = true;
  }

  return {
    status: 'saved',
    savedToOffline,
    exportedToPc,
    blob: finalBlob,
    fileName,
    format: detectedExt,
    sourceMethod,
    durationSec: finalDurationSec,
  };
}
