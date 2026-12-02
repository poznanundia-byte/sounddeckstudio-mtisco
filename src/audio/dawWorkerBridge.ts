import {
  CTRL_IDX_STATE,
  CTRL_STATE_READY,
  computeRenderSlabByteLength,
  createRenderSlabBuffer,
  mapRenderSlabViews,
  type RenderSurfaceKind,
  type WorkerDspOp,
  type WorkerHeartbeatEvent,
} from '../workers/dawAudioProtocol';
import {
  applyWorkerDspInPlace,
  computeTrackRenderSlab,
  encodeChannelsToWavArrayBuffer,
  scanVocalBeatAlign,
  type WorkerDspParams,
} from '../workers/dawAudioWorker';

export interface TrackRenderSurface {
  buckets: number;
  specCols: number;
  specBands: number;
  mins: Float32Array;
  maxs: Float32Array;
  rms: Float32Array;
  specEnergies: Float32Array;
  sharedMode: 'SharedArrayBuffer' | 'TransferablePingPong' | 'Fallback';
}

interface PendingJob<T> {
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
  onProgress?: (percent: number, chunkIndex: number, totalChunks: number) => void;
  timer: number;
}

let workerInstance: Worker | null = null;
let workerHealthy = true;
let nextJobSeq = 1;
let nextBufferId = 1;

const pendingJobs = new Map<string, PendingJob<unknown>>();
const bufferIdMap = new WeakMap<AudioBuffer, string>();
const workerRegisteredBuffers = new WeakSet<AudioBuffer>();
const surfaceCache = new WeakMap<AudioBuffer, Map<string, TrackRenderSurface>>();
const inFlightRenders = new Map<string, Promise<TrackRenderSurface>>();

export interface WorkerHeartbeatSnapshot {
  seq: number;
  lastHeartbeatAt: number;
  activeJobCount: number;
  activeSessions: string[];
}

type HeartbeatListener = (snapshot: WorkerHeartbeatSnapshot) => void;
const heartbeatListeners = new Set<HeartbeatListener>();
const activeHeartbeatLeases = new Map<string, string>();
let heartbeatLeaseSeq = 1;
let lastHeartbeatSnapshot: WorkerHeartbeatSnapshot = {
  seq: 0,
  lastHeartbeatAt: 0,
  activeJobCount: 0,
  activeSessions: [],
};

function notifyHeartbeatListeners(snap: WorkerHeartbeatSnapshot) {
  lastHeartbeatSnapshot = snap;
  for (const listener of heartbeatListeners) {
    try {
      listener(snap);
    } catch {
      // Ignore individual subscriber errors
    }
  }
}

export function getLastWorkerHeartbeat(): WorkerHeartbeatSnapshot {
  return lastHeartbeatSnapshot;
}

export function subscribeWorkerHeartbeat(listener: HeartbeatListener): () => void {
  heartbeatListeners.add(listener);
  return () => {
    heartbeatListeners.delete(listener);
  };
}

export function acquireWorkerHeartbeat(taskLabel = 'audio_task'): () => void {
  const sessionId = `hb_${heartbeatLeaseSeq++}_${taskLabel.slice(0, 24)}`;
  activeHeartbeatLeases.set(sessionId, taskLabel);
  const w = getOrSpawnWorker();
  if (w) {
    try {
      w.postMessage({ type: 'heartbeat_start', sessionId });
    } catch {
      // Ignore postMessage failure
    }
  }
  return () => {
    activeHeartbeatLeases.delete(sessionId);
    if (workerInstance) {
      try {
        workerInstance.postMessage({ type: 'heartbeat_stop', sessionId });
      } catch {
        // Ignore postMessage failure
      }
    }
  };
}

// Reusable shared/transferable render buffer pool keyed by byteLength
const renderSlabPool: (SharedArrayBuffer | ArrayBuffer)[] = [];
const MAX_SLAB_POOL = 6;

function borrowRenderSlab(byteLength: number): SharedArrayBuffer | ArrayBuffer {
  for (let i = 0; i < renderSlabPool.length; i++) {
    if (renderSlabPool[i].byteLength >= byteLength) {
      const reused = renderSlabPool.splice(i, 1)[0];
      return reused;
    }
  }
  const canUseShared =
    typeof SharedArrayBuffer !== 'undefined' &&
    typeof globalThis !== 'undefined' &&
    Boolean((globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated);
  return canUseShared ? new SharedArrayBuffer(byteLength) : new ArrayBuffer(byteLength);
}

function releaseRenderSlab(slab: SharedArrayBuffer | ArrayBuffer): void {
  if (renderSlabPool.length >= MAX_SLAB_POOL) {
    renderSlabPool.shift();
  }
  renderSlabPool.push(slab);
}

function getBufferKey(buffer: AudioBuffer): string {
  let id = bufferIdMap.get(buffer);
  if (!id) {
    id = `pcm_${nextBufferId++}`;
    bufferIdMap.set(buffer, id);
  }
  return id;
}

function getCacheKey(
  buckets: number,
  specCols: number,
  kind: RenderSurfaceKind
): string {
  return `${kind}:${buckets}:${specCols}`;
}

function getOrSpawnWorker(): Worker | null {
  if (!workerHealthy) return null;
  if (workerInstance) return workerInstance;

  try {
    const w = new Worker(new URL('../workers/dawAudioWorker.ts', import.meta.url), {
      type: 'module',
    });

    w.onmessage = (
      event: MessageEvent<
        | {
            type:
              | 'render_track_surface_done'
              | 'process_dsp_done'
              | 'scan_beat_align_done'
              | 'encode_wav_done'
              | 'encode_wav_progress'
              | 'error';
            jobId: string;
            slabBuffer?: SharedArrayBuffer | ArrayBuffer;
            channels?: Float32Array[];
            result?: unknown;
            wavBuffer?: ArrayBuffer;
            percent?: number;
            chunkIndex?: number;
            totalChunks?: number;
            error?: string;
          }
        | WorkerHeartbeatEvent
      >
    ) => {
      const msg = event.data;
      if (!msg) return;

      if (msg.type === 'worker_heartbeat') {
        notifyHeartbeatListeners({
          seq: msg.seq,
          lastHeartbeatAt: Date.now(),
          activeJobCount: msg.activeJobCount,
          activeSessions: msg.activeSessions,
        });
        return;
      }

      if (!msg.jobId) return;
      const pending = pendingJobs.get(msg.jobId);
      if (!pending) return;

      if (msg.type === 'encode_wav_progress') {
        notifyHeartbeatListeners({
          seq: lastHeartbeatSnapshot.seq + 1,
          lastHeartbeatAt: Date.now(),
          activeJobCount: pendingJobs.size,
          activeSessions: Array.from(activeHeartbeatLeases.values()),
        });
        pending.onProgress?.(
          msg.percent ?? 0,
          msg.chunkIndex ?? 1,
          msg.totalChunks ?? 1
        );
        return;
      }

      pendingJobs.delete(msg.jobId);
      window.clearTimeout(pending.timer);

      if (msg.type === 'error') {
        pending.reject(new Error(msg.error || 'DAW worker job failed.'));
      } else {
        pending.resolve(msg);
      }
    };

    w.onerror = (ev) => {
      if (typeof ev?.preventDefault === 'function') {
        ev.preventDefault();
      }
      workerHealthy = false;
      try {
        w.terminate();
      } catch {
        // ignore
      }
      workerInstance = null;
      for (const [jobId, pending] of pendingJobs.entries()) {
        window.clearTimeout(pending.timer);
        pendingJobs.delete(jobId);
        pending.reject(new Error('Worker interrupted; falling back cleanly.'));
      }
    };

    workerInstance = w;
    return workerInstance;
  } catch {
    workerHealthy = false;
    return null;
  }
}

function extractChannelsCopy(
  source: AudioBuffer,
  preferShared = false
): Float32Array[] {
  const numCh = Math.min(2, Math.max(1, source.numberOfChannels));
  const useShared =
    preferShared &&
    typeof SharedArrayBuffer !== 'undefined' &&
    typeof globalThis !== 'undefined' &&
    Boolean((globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numCh; ch++) {
    const src = source.getChannelData(ch);
    if (useShared) {
      const sab = new SharedArrayBuffer(src.byteLength);
      const view = new Float32Array(sab);
      view.set(src);
      channels.push(view);
    } else {
      channels.push(new Float32Array(src));
    }
  }
  return channels;
}

function buildAudioBuffer(
  ctx: BaseAudioContext,
  channels: Float32Array[],
  sampleRate: number
): AudioBuffer {
  const numCh = Math.max(1, channels.length);
  const len = Math.max(1, channels[0]?.length || 1);
  const out = ctx.createBuffer(numCh, len, sampleRate);
  for (let ch = 0; ch < numCh; ch++) {
    const src = channels[ch];
    if (src && src.length === len) {
      out.getChannelData(ch).set(src);
    }
  }
  return out;
}

export function getCachedTrackRenderSurface(
  buffer: AudioBuffer,
  targetBuckets: number,
  kind: RenderSurfaceKind = 'full',
  includeSpectrogram = false
): TrackRenderSurface | null {
  const buckets = Math.max(64, Math.min(4096, Math.round(targetBuckets)));
  const specCols = includeSpectrogram ? Math.max(64, Math.min(512, Math.round(buckets / 3))) : 0;
  const key = getCacheKey(buckets, specCols, kind);
  return surfaceCache.get(buffer)?.get(key) || null;
}

/**
 * Offloads track waveform mipmap + spectrogram matrix computation into dawAudioWorker
 * via a structured shared-buffer slab (`SharedArrayBuffer` when crossOriginIsolated,
 * or zero-copy pooled `Transferable` `ArrayBuffer` ping-pong otherwise).
 */
export async function requestTrackRenderSurface(
  buffer: AudioBuffer,
  targetBuckets: number,
  kind: RenderSurfaceKind = 'full',
  includeSpectrogram = false
): Promise<TrackRenderSurface> {
  const buckets = Math.max(64, Math.min(4096, Math.round(targetBuckets)));
  const specCols = includeSpectrogram ? Math.max(64, Math.min(512, Math.round(buckets / 3))) : 0;
  const specBands = 16;

  const existing = surfaceCache.get(buffer)?.get(getCacheKey(buckets, specCols, kind));
  if (existing) return existing;

  const bufferKey = getBufferKey(buffer);
  const flightKey = `${bufferKey}:${getCacheKey(buckets, specCols, kind)}`;
  const activeFlight = inFlightRenders.get(flightKey);
  if (activeFlight) return activeFlight;

  const promise = (async (): Promise<TrackRenderSurface> => {
    const jobSeq = nextJobSeq++;
    const jobId = `render_${jobSeq}`;
    const byteLength = computeRenderSlabByteLength(buckets, specCols, specBands);
    const slabBuffer =
      borrowRenderSlab(byteLength) || createRenderSlabBuffer(buckets, specCols, specBands, true);
    const worker = getOrSpawnWorker();

    if (worker) {
      try {
        const needsRegister = !workerRegisteredBuffers.has(buffer);
        const channelsToSend = needsRegister ? extractChannelsCopy(buffer, true) : undefined;
        if (needsRegister) {
          workerRegisteredBuffers.add(buffer);
        }

        const response = await new Promise<{ slabBuffer?: SharedArrayBuffer | ArrayBuffer }>(
          (resolve, reject) => {
            const timer = window.setTimeout(() => {
              pendingJobs.delete(jobId);
              reject(new Error('Track render worker timed out'));
            }, 3500);
            pendingJobs.set(jobId, {
              resolve: (val) => resolve(val as { slabBuffer?: SharedArrayBuffer | ArrayBuffer }),
              reject,
              timer,
            });

            const transfers: Transferable[] = [];
            const isSharedSlab =
              typeof SharedArrayBuffer !== 'undefined' && slabBuffer instanceof SharedArrayBuffer;
            if (!isSharedSlab) {
              transfers.push(slabBuffer as ArrayBuffer);
            }
            if (channelsToSend) {
              for (const ch of channelsToSend) {
                if (
                  !(
                    typeof SharedArrayBuffer !== 'undefined' &&
                    ch.buffer instanceof SharedArrayBuffer
                  )
                ) {
                  transfers.push(ch.buffer);
                }
              }
            }

            worker.postMessage(
              {
                type: 'render_track_surface',
                jobId,
                jobSeq,
                bufferKey,
                sampleRate: buffer.sampleRate,
                buckets,
                specCols,
                specBands,
                kind,
                channels: channelsToSend,
                slabBuffer,
              },
              transfers
            );
          }
        );

        const returnedSlab = response.slabBuffer || slabBuffer;
        const views = mapRenderSlabViews(returnedSlab, buckets, specCols, specBands);
        const stateVal = views.isShared
          ? Atomics.load(views.ctrl, CTRL_IDX_STATE)
          : views.ctrl[CTRL_IDX_STATE];
        if (stateVal === CTRL_STATE_READY) {
          // Snapshot compact float views (~20–80 KB) so the pooled slab returns immediately
          const surface: TrackRenderSurface = {
            buckets,
            specCols,
            specBands,
            mins: new Float32Array(views.mins),
            maxs: new Float32Array(views.maxs),
            rms: new Float32Array(views.rms),
            specEnergies: new Float32Array(views.specEnergies),
            sharedMode: views.isShared ? 'SharedArrayBuffer' : 'TransferablePingPong',
          };
          releaseRenderSlab(returnedSlab);
          let map = surfaceCache.get(buffer);
          if (!map) {
            map = new Map();
            surfaceCache.set(buffer, map);
          }
          map.set(getCacheKey(buckets, specCols, kind), surface);
          return surface;
        }
      } catch {
        // Fall through cleanly to local fallback
        workerRegisteredBuffers.delete(buffer);
      }
    }

    // Fallback when module workers are unavailable
    const chL = buffer.getChannelData(0);
    const chR = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : chL;
    const fallbackSlab = createRenderSlabBuffer(buckets, specCols, specBands, false);
    computeTrackRenderSlab(
      buffer.numberOfChannels > 1 ? [chL, chR] : [chL],
      buffer.sampleRate,
      fallbackSlab,
      jobSeq,
      buckets,
      specCols,
      specBands,
      kind
    );
    const views = mapRenderSlabViews(fallbackSlab, buckets, specCols, specBands);
    const surface: TrackRenderSurface = {
      buckets,
      specCols,
      specBands,
      mins: views.mins,
      maxs: views.maxs,
      rms: views.rms,
      specEnergies: views.specEnergies,
      sharedMode: 'Fallback',
    };
    let map = surfaceCache.get(buffer);
    if (!map) {
      map = new Map();
      surfaceCache.set(buffer, map);
    }
    map.set(getCacheKey(buckets, specCols, kind), surface);
    return surface;
  })().finally(() => {
    inFlightRenders.delete(flightKey);
  });

  inFlightRenders.set(flightKey, promise);
  return promise;
}

/**
 * Offloads heavy DAW audio DSP processing (Auto-Tune, Noise Gate, Fade, Reverse,
 * Invert, Normalize/Amplify, Soft-Clip Leveler) to dawAudioWorker via shared/transferred
 * channel buffers so the browser UI never freezes.
 */
export async function runWorkerAudioDsp(
  ctx: BaseAudioContext,
  source: AudioBuffer,
  op: WorkerDspOp,
  params: Omit<WorkerDspParams, 'sampleRate'> = {}
): Promise<AudioBuffer> {
  const fullParams: WorkerDspParams = {
    ...params,
    sampleRate: source.sampleRate,
  };
  const worker = getOrSpawnWorker();
  const channels = extractChannelsCopy(source, true);

  if (worker) {
    const jobId = `dsp_${nextJobSeq++}`;
    try {
      const response = await new Promise<{ channels?: Float32Array[] }>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          pendingJobs.delete(jobId);
          reject(new Error('DSP worker timeout'));
        }, 12000);
        pendingJobs.set(jobId, {
          resolve: (val) => resolve(val as { channels?: Float32Array[] }),
          reject,
          timer,
        });

        const transfers: Transferable[] = channels
          .filter(
            (c) =>
              !(typeof SharedArrayBuffer !== 'undefined' && c.buffer instanceof SharedArrayBuffer)
          )
          .map((c) => c.buffer);

        worker.postMessage(
          {
            type: 'process_dsp',
            jobId,
            op,
            channels,
            params: fullParams,
          },
          transfers
        );
      });

      if (response.channels && response.channels.length > 0) {
        return buildAudioBuffer(ctx, response.channels, source.sampleRate);
      }
    } catch {
      // Fall back cleanly using fresh channel copy if transferred buffers were neutered
    }
  }

  const fallbackChannels = extractChannelsCopy(source, false);
  applyWorkerDspInPlace(fallbackChannels, op, fullParams);
  return buildAudioBuffer(ctx, fallbackChannels, source.sampleRate);
}

export async function scanBeatAlignInWorker(
  source: AudioBuffer,
  currentOffsetSec: number,
  bpm = 112,
  toleranceSec = 1.2
): Promise<{
  newOffsetSec: number;
  shiftMs: number;
  alignedBeat: number;
  firstVocalOnsetSec: number;
}> {
  const ch0Copy = new Float32Array(source.getChannelData(0));
  const worker = getOrSpawnWorker();

  if (worker) {
    const jobId = `align_${nextJobSeq++}`;
    try {
      const response = await new Promise<{
        result?: {
          newOffsetSec: number;
          shiftMs: number;
          alignedBeat: number;
          firstVocalOnsetSec: number;
        };
      }>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          pendingJobs.delete(jobId);
          reject(new Error('Beat align worker timeout'));
        }, 5000);
        pendingJobs.set(jobId, {
          resolve: (val) =>
            resolve(
              val as {
                result?: {
                  newOffsetSec: number;
                  shiftMs: number;
                  alignedBeat: number;
                  firstVocalOnsetSec: number;
                };
              }
            ),
          reject,
          timer,
        });

        worker.postMessage(
          {
            type: 'scan_beat_align',
            jobId,
            channel0: ch0Copy,
            sampleRate: source.sampleRate,
            currentOffsetSec,
            bpm,
            toleranceSec,
          },
          [ch0Copy.buffer]
        );
      });

      if (response.result) return response.result;
    } catch {
      // Fallback below
    }
  }

  return scanVocalBeatAlign(
    source.getChannelData(0),
    source.sampleRate,
    currentOffsetSec,
    bpm,
    toleranceSec
  );
}

export async function encodeAudioBufferToWavInWorker(
  source: AudioBuffer,
  onProgress?: (percent: number, chunkIndex: number, totalChunks: number) => void
): Promise<Blob> {
  const channels = extractChannelsCopy(source, false);
  const worker = getOrSpawnWorker();

  if (worker) {
    const jobId = `wav_${nextJobSeq++}`;
    try {
      const response = await new Promise<{ wavBuffer?: ArrayBuffer }>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          pendingJobs.delete(jobId);
          reject(new Error('WAV encoder worker timeout'));
        }, 20000);
        pendingJobs.set(jobId, {
          resolve: (val) => resolve(val as { wavBuffer?: ArrayBuffer }),
          reject,
          onProgress,
          timer,
        });

        worker.postMessage(
          {
            type: 'encode_wav',
            jobId,
            channels,
            sampleRate: source.sampleRate,
          },
          channels.map((c) => c.buffer)
        );
      });

      if (response.wavBuffer) {
        return new Blob([response.wavBuffer], { type: 'audio/wav' });
      }
    } catch {
      // Fallback below
    }
  }

  const fallbackChannels = extractChannelsCopy(source, false);
  const ab = encodeChannelsToWavArrayBuffer(fallbackChannels, source.sampleRate, onProgress);
  return new Blob([ab], { type: 'audio/wav' });
}
