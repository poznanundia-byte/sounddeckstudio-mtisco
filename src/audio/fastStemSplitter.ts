import { getBotProtectionHeaders } from '../services/recaptchaSecurity';
import { getCachedBackendAvailability, resolveApiUrl } from '../services/apiClient';
import {
  streamExtractAllStems,
  type StemFilterProfile,
  type StemRole,
} from './stemIsolationGraph';

export type StemSplitPreset = 'balanced' | 'vocal_focus' | 'club_drums' | 'instrumental';

export interface StemSplitProgress {
  percent: number;
  stage: string;
  activeStem?: StemRole | 'prepare' | 'ai_stream';
  chunkIndex?: number;
  totalChunks?: number;
  processedSec?: number;
  totalSec?: number;
}

export interface FileStreamReadProgress {
  percent: number;
  bytesRead: number;
  totalBytes: number;
  chunkIndex: number;
  totalChunks: number;
  stage: string;
}

export interface StemAcousticFingerprint {
  durationSec: number;
  sampleRate: number;
  channels: number;
  rmsDb: number;
  lowEnergyRatio: number;
  midEnergyRatio: number;
  highEnergyRatio: number;
  stereoWidth: number;
  transientScore: number;
}

export interface StemSplitResult {
  vocals: AudioBuffer;
  drums: AudioBuffer;
  bass: AudioBuffer;
  other: AudioBuffer;
  engineLabel: string;
  detectedStyle: string;
  durationMs: number;
}

export interface InstantStemPlan {
  profile: StemFilterProfile;
  engineLabel: string;
  detectedStyle: string;
  durationMs: number;
}

export const PRESET_PROFILES: Record<StemSplitPreset, StemFilterProfile> = {
  balanced: {
    vocalCenterBias: 1.35,
    vocalLowCutHz: 210,
    vocalHighCutHz: 6400,
    bassCutoffHz: 185,
    drumTransientSensitivity: 1.45,
    sideInstrumentBoost: 1.15,
  },
  vocal_focus: {
    vocalCenterBias: 1.75,
    vocalLowCutHz: 245,
    vocalHighCutHz: 7400,
    bassCutoffHz: 170,
    drumTransientSensitivity: 1.25,
    sideInstrumentBoost: 0.95,
  },
  club_drums: {
    vocalCenterBias: 1.2,
    vocalLowCutHz: 220,
    vocalHighCutHz: 6000,
    bassCutoffHz: 210,
    drumTransientSensitivity: 1.95,
    sideInstrumentBoost: 1.1,
  },
  instrumental: {
    vocalCenterBias: 0.85,
    vocalLowCutHz: 260,
    vocalHighCutHz: 5200,
    bassCutoffHz: 195,
    drumTransientSensitivity: 1.5,
    sideInstrumentBoost: 1.55,
  },
};

function assertNotAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException('Stem separation cancelled by user.', 'AbortError');
  }
}

/**
 * Streams a File or Blob in bounded binary chunks via ReadableStream (or 512 KB slices),
 * preventing large binary reads from stalling the UI thread while emitting byte progress.
 */
export async function readFileAsArrayBufferStreamed(
  file: Blob,
  onProgress?: (p: FileStreamReadProgress) => void,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
  const totalBytes = Math.max(1, file.size);
  const chunkSize = 512 * 1024;
  const estTotalChunks = Math.max(1, Math.ceil(totalBytes / chunkSize));
  const chunks: Uint8Array[] = [];
  let bytesRead = 0;
  let chunkIndex = 0;

  assertNotAborted(signal);

  if (typeof file.stream === 'function') {
    const reader = file.stream().getReader();
    try {
      while (true) {
        assertNotAborted(signal);
        const { value, done } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          chunks.push(value);
          bytesRead += value.byteLength;
          chunkIndex += 1;
          onProgress?.({
            percent: Math.min(100, Math.round((bytesRead / totalBytes) * 100)),
            bytesRead,
            totalBytes,
            chunkIndex,
            totalChunks: Math.max(estTotalChunks, chunkIndex),
            stage: `Streaming audio binary (${(bytesRead / (1024 * 1024)).toFixed(1)} / ${(totalBytes / (1024 * 1024)).toFixed(1)} MB)...`,
          });
          if (chunkIndex % 4 === 0) {
            await new Promise<void>((r) => window.setTimeout(r, 0));
          }
        }
      }
    } catch (err) {
      try {
        await reader.cancel();
      } catch {
        // Ignore cancel failure
      }
      throw err;
    }
  } else {
    for (let offset = 0; offset < file.size; offset += chunkSize) {
      assertNotAborted(signal);
      const sliceBuf = await file.slice(offset, Math.min(file.size, offset + chunkSize)).arrayBuffer();
      const view = new Uint8Array(sliceBuf);
      chunks.push(view);
      bytesRead += view.byteLength;
      chunkIndex += 1;
      onProgress?.({
        percent: Math.min(100, Math.round((bytesRead / totalBytes) * 100)),
        bytesRead,
        totalBytes,
        chunkIndex,
        totalChunks: estTotalChunks,
        stage: `Reading audio chunk ${chunkIndex}/${estTotalChunks}...`,
      });
      await new Promise<void>((r) => window.setTimeout(r, 0));
    }
  }

  const out = new Uint8Array(bytesRead);
  let writeOffset = 0;
  for (const part of chunks) {
    out.set(part, writeOffset);
    writeOffset += part.byteLength;
  }
  return out.buffer;
}

export function analyzeTrackFingerprint(buffer: AudioBuffer): StemAcousticFingerprint {
  const numCh = buffer.numberOfChannels;
  const len = buffer.length;
  const sr = buffer.sampleRate;
  const inL = buffer.getChannelData(0);
  const inR = numCh > 1 ? buffer.getChannelData(1) : inL;

  const numWindows = 32;
  const windowSize = Math.min(1024, len);
  const step = Math.max(1, Math.floor((len - windowSize) / Math.max(1, numWindows - 1)));

  let sumSq = 0;
  let midSq = 0;
  let sideSq = 0;
  let lowApproxSq = 0;
  let highApproxSq = 0;
  let diffSum = 0;
  let sampleCount = 0;

  for (let w = 0; w < numWindows && w * step < len; w++) {
    const start = w * step;
    const end = Math.min(len, start + windowSize);
    let lpState = 0;
    let prev = 0;

    for (let i = start; i < end; i++) {
      const l = inL[i];
      const r = inR[i];
      const mid = 0.5 * (l + r);
      const side = 0.5 * (l - r);

      sumSq += mid * mid;
      midSq += mid * mid;
      sideSq += side * side;

      lpState += 0.03 * (mid - lpState);
      lowApproxSq += lpState * lpState;
      const hi = mid - prev;
      highApproxSq += hi * hi;
      diffSum += Math.abs(hi);
      prev = mid;
      sampleCount++;
    }
  }

  const safeN = Math.max(1, sampleCount);
  const rms = Math.sqrt(sumSq / safeN);
  const rmsDb = Math.max(-60, Math.min(0, 20 * Math.log10(Math.max(1e-5, rms))));

  const lowE = lowApproxSq / safeN;
  const highE = highApproxSq / safeN;
  const totalApprox = lowE + highE + sumSq / safeN + 1e-8;

  const lowEnergyRatio = Number(Math.min(0.85, lowE / totalApprox).toFixed(3));
  const highEnergyRatio = Number(Math.min(0.85, highE / totalApprox).toFixed(3));
  const midEnergyRatio = Number(Math.max(0.1, 1 - lowEnergyRatio - highEnergyRatio).toFixed(3));
  const stereoWidth = Number(Math.min(1, Math.sqrt(sideSq / (midSq + 1e-7))).toFixed(3));
  const transientScore = Number(Math.min(2.5, diffSum / safeN / (rms + 1e-5)).toFixed(3));

  return {
    durationSec: Number(buffer.duration.toFixed(2)),
    sampleRate: sr,
    channels: numCh,
    rmsDb: Number(rmsDb.toFixed(1)),
    lowEnergyRatio,
    midEnergyRatio,
    highEnergyRatio,
    stereoWidth,
    transientScore,
  };
}

function clampSpectralProfile(
  raw: Partial<StemFilterProfile> | undefined,
  base: StemFilterProfile
): StemFilterProfile {
  return {
    vocalCenterBias: Number(raw?.vocalCenterBias) || base.vocalCenterBias,
    vocalLowCutHz: Number(raw?.vocalLowCutHz) || base.vocalLowCutHz,
    vocalHighCutHz: Number(raw?.vocalHighCutHz) || base.vocalHighCutHz,
    bassCutoffHz: Number(raw?.bassCutoffHz) || base.bassCutoffHz,
    drumTransientSensitivity:
      Number(raw?.drumTransientSensitivity) || base.drumTransientSensitivity,
    sideInstrumentBoost: Number(raw?.sideInstrumentBoost) || base.sideInstrumentBoost,
  };
}

async function fetchGeminiSpectralProfileStream(
  fingerprint: StemAcousticFingerprint,
  preset: StemSplitPreset,
  trackName?: string,
  options: {
    signal?: AbortSignal;
    onStage?: (stage: string, percent: number) => void;
  } = {}
): Promise<{
  profile: StemFilterProfile;
  engineLabel: string;
  detectedStyle: string;
}> {
  const base = PRESET_PROFILES[preset];
  const fallback = {
    profile: { ...base },
    engineLabel: 'Chunked Stream Web Audio Stem Engine',
    detectedStyle: preset === 'club_drums' ? 'Club / Rhythm' : 'Studio Balanced',
  };

  if (getCachedBackendAvailability() === false) {
    return fallback;
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 1600);
  const onExternalAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const headers = await getBotProtectionHeaders('audio_stem_split').catch(() => ({}));
    const res = await fetch(resolveApiUrl('/api/ai/stem-split/stream'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      signal: controller.signal,
      body: JSON.stringify({
        fingerprint,
        preset,
        trackName: trackName || 'Untitled Track',
      }),
    });

    if (res.ok && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let lineBuf = '';
      let resolvedProfile: {
        profile: StemFilterProfile;
        engineLabel: string;
        detectedStyle: string;
      } | null = null;

      while (true) {
        assertNotAborted(options.signal);
        const { value, done } = await reader.read();
        if (done) break;
        lineBuf += decoder.decode(value, { stream: true });
        const lines = lineBuf.split('\n');
        lineBuf = lines.pop() ?? '';
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          try {
            const ev = JSON.parse(line) as {
              type?: string;
              stage?: string;
              percent?: number;
              profile?: Partial<StemFilterProfile>;
              engineLabel?: string;
              detectedStyle?: string;
            };
            if (ev.type === 'stage' && ev.stage) {
              options.onStage?.(ev.stage, Number(ev.percent) || 18);
            } else if (ev.type === 'profile' && ev.profile) {
              resolvedProfile = {
                profile: clampSpectralProfile(ev.profile, base),
                engineLabel: ev.engineLabel || 'Gemini Spectral AI Stream + Chunked Web Audio DSP',
                detectedStyle: ev.detectedStyle || fallback.detectedStyle,
              };
            }
          } catch {
            // Skip malformed NDJSON fragment
          }
        }
      }

      if (resolvedProfile) return resolvedProfile;
    }

    // Standard JSON endpoint fallback
    const jsonRes = await fetch(resolveApiUrl('/api/ai/stem-split'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      signal: controller.signal,
      body: JSON.stringify({
        fingerprint,
        preset,
        trackName: trackName || 'Untitled Track',
      }),
    });
    if (!jsonRes.ok) return fallback;
    const data = (await jsonRes.json()) as {
      profile?: Partial<StemFilterProfile>;
      engineLabel?: string;
      detectedStyle?: string;
    };
    if (!data?.profile) return fallback;
    return {
      profile: clampSpectralProfile(data.profile, base),
      engineLabel: data.engineLabel || 'Gemini Spectral AI + Chunked Web Audio DSP',
      detectedStyle: data.detectedStyle || fallback.detectedStyle,
    };
  } catch (err) {
    if (options.signal?.aborted) throw err;
    return fallback;
  } finally {
    options.signal?.removeEventListener('abort', onExternalAbort);
    window.clearTimeout(timeout);
  }
}

/**
 * Zero-RAM, instant (~10–900ms) DAW stem calibration via NDJSON Gemini spectral stream:
 * Attaches real-time native Web Audio stem busses immediately, while long materializations/exports
 * automatically use chunked ReadableStream processing.
 */
export async function prepareInstantStemProfiles(
  source: AudioBuffer,
  options: {
    preset?: StemSplitPreset;
    trackName?: string;
    useGeminiTuning?: boolean;
    signal?: AbortSignal;
    onProgress?: (p: StemSplitProgress) => void;
  } = {}
): Promise<InstantStemPlan> {
  const startedAt = performance.now();
  const preset = options.preset || 'balanced';
  const onProgress = options.onProgress;

  assertNotAborted(options.signal);
  onProgress?.({
    percent: 18,
    stage: 'Sampling acoustic fingerprint...',
    activeStem: 'prepare',
  });
  const fingerprint = analyzeTrackFingerprint(source);

  let tuned = {
    profile: { ...PRESET_PROFILES[preset] },
    engineLabel: 'Chunked Stream Native Web Audio Matrix',
    detectedStyle: 'Studio Balanced',
  };

  if (options.useGeminiTuning !== false) {
    onProgress?.({
      percent: 45,
      stage: 'Streaming crossover profile from Gemini Spectral AI...',
      activeStem: 'ai_stream',
    });
    tuned = await fetchGeminiSpectralProfileStream(fingerprint, preset, options.trackName, {
      signal: options.signal,
      onStage: (stage, pct) =>
        onProgress?.({
          percent: Math.max(45, Math.min(82, pct * 3)),
          stage,
          activeStem: 'ai_stream',
        }),
    });
  }

  assertNotAborted(options.signal);
  onProgress?.({
    percent: 92,
    stage: 'Attaching zero-copy real-time stem busses...',
    activeStem: 'prepare',
  });
  const durationMs = Math.max(1, Math.round(performance.now() - startedAt));
  onProgress?.({
    percent: 100,
    stage: `4 real-time stems ready in ${(durationMs / 1000).toFixed(2)}s`,
    activeStem: 'prepare',
  });

  return {
    profile: tuned.profile,
    engineLabel: tuned.engineLabel,
    detectedStyle: tuned.detectedStyle,
    durationMs,
  };
}

/**
 * Chunked ReadableStream 4-Stem Extractor:
 * 1) Streams acoustic crossover parameters from Gemini Spectral AI (NDJSON).
 * 2) Extracts Vocals, Drums, Bass, and Other sequentially in 6-second warm-up padded
 *    Web Audio slices via ReadableStream, reporting chunk-by-chunk progress and supporting cancelation.
 */
export async function splitAudioWithGeminiAndWorker(
  _ctx: BaseAudioContext,
  source: AudioBuffer,
  options: {
    preset?: StemSplitPreset;
    trackName?: string;
    useGeminiTuning?: boolean;
    chunkDurationSec?: number;
    basePercent?: number;
    signal?: AbortSignal;
    onProgress?: (p: StemSplitProgress) => void;
  } = {}
): Promise<StemSplitResult> {
  const startedAt = performance.now();
  const preset = options.preset || 'balanced';
  const onProgress = options.onProgress;
  const basePct = options.basePercent ?? 8;

  assertNotAborted(options.signal);
  onProgress?.({
    percent: basePct,
    stage: 'Analyzing acoustic fingerprint...',
    activeStem: 'prepare',
  });
  const fingerprint = analyzeTrackFingerprint(source);

  let tuned = {
    profile: { ...PRESET_PROFILES[preset] },
    engineLabel: 'Chunked Stream Web Audio Stem Engine',
    detectedStyle: 'Studio Balanced',
  };

  if (options.useGeminiTuning !== false) {
    onProgress?.({
      percent: Math.min(22, basePct + 6),
      stage: 'Streaming spectral calibration from Gemini AI...',
      activeStem: 'ai_stream',
    });
    tuned = await fetchGeminiSpectralProfileStream(fingerprint, preset, options.trackName, {
      signal: options.signal,
      onStage: (stage, pct) =>
        onProgress?.({
          percent: Math.max(basePct + 6, Math.min(24, pct)),
          stage,
          activeStem: 'ai_stream',
        }),
    });
  }

  const stems = await streamExtractAllStems(source, tuned.profile, {
    basePercent: Math.max(25, basePct + 14),
    endPercent: 99,
    chunkDurationSec: options.chunkDurationSec ?? 6,
    signal: options.signal,
    onProgress: (mp) => {
      onProgress?.({
        percent: mp.percent,
        stage: mp.stage,
        activeStem: mp.activeStem,
        chunkIndex: mp.chunkIndex,
        totalChunks: mp.totalChunks,
        processedSec: mp.processedSec,
        totalSec: mp.totalSec,
      });
    },
  });

  const durationMs = Math.max(1, Math.round(performance.now() - startedAt));
  onProgress?.({
    percent: 100,
    stage: `Separated 4 stems via chunked streams in ${(durationMs / 1000).toFixed(2)}s`,
    processedSec: source.duration,
    totalSec: source.duration,
  });

  return {
    vocals: stems.vocals,
    drums: stems.drums,
    bass: stems.bass,
    other: stems.other,
    engineLabel: tuned.engineLabel,
    detectedStyle: tuned.detectedStyle,
    durationMs,
  };
}
