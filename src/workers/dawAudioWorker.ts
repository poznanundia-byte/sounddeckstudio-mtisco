import {
  CTRL_IDX_BUCKETS,
  CTRL_IDX_CHANNELS,
  CTRL_IDX_JOB_SEQ,
  CTRL_IDX_SAMPLE_COUNT,
  CTRL_IDX_SAMPLE_RATE,
  CTRL_IDX_SPEC_BANDS,
  CTRL_IDX_SPEC_COLS,
  CTRL_IDX_STATE,
  CTRL_STATE_ERROR,
  CTRL_STATE_READY,
  CTRL_STATE_WORKING,
  mapRenderSlabViews,
  type RenderSurfaceKind,
  type WorkerDspOp,
} from './dawAudioProtocol';

interface CachedPcmEntry {
  sampleRate: number;
  channels: Float32Array[];
}

const MAX_CACHED_TRACKS = 12;
const pcmRegistry = new Map<string, CachedPcmEntry>();

function touchPcmRegistry(key: string, entry: CachedPcmEntry) {
  if (pcmRegistry.has(key)) {
    pcmRegistry.delete(key);
  }
  pcmRegistry.set(key, entry);
  while (pcmRegistry.size > MAX_CACHED_TRACKS) {
    const oldestKey = pcmRegistry.keys().next().value;
    if (!oldestKey) break;
    pcmRegistry.delete(oldestKey);
  }
}

export function computeTrackRenderSlab(
  channels: Float32Array[],
  sampleRate: number,
  slabBuffer: SharedArrayBuffer | ArrayBuffer,
  jobSeq: number,
  buckets: number,
  specCols: number,
  specBands: number,
  kind: RenderSurfaceKind
): void {
  const views = mapRenderSlabViews(slabBuffer, buckets, specCols, specBands);
  const { isShared, ctrl, mins, maxs, rms, specEnergies } = views;

  const channelL = channels[0] || new Float32Array(0);
  const channelR = channels.length > 1 ? channels[1] : channelL;
  const len = channelL.length;

  if (isShared) {
    Atomics.store(ctrl, CTRL_IDX_STATE, CTRL_STATE_WORKING);
  } else {
    ctrl[CTRL_IDX_STATE] = CTRL_STATE_WORKING;
  }
  ctrl[CTRL_IDX_JOB_SEQ] = jobSeq;
  ctrl[CTRL_IDX_BUCKETS] = buckets;
  ctrl[CTRL_IDX_SPEC_COLS] = specCols;
  ctrl[CTRL_IDX_SPEC_BANDS] = specBands;
  ctrl[CTRL_IDX_SAMPLE_COUNT] = len;
  ctrl[CTRL_IDX_CHANNELS] = channels.length;
  ctrl[CTRL_IDX_SAMPLE_RATE] = sampleRate;

  if (len > 0 && buckets > 0) {
    const samplesPerBucket = len / buckets;
    const stride = Math.max(1, Math.floor(samplesPerBucket / 32));
    let lpState = 0;

    for (let b = 0; b < buckets; b++) {
      const s0 = Math.floor(b * samplesPerBucket);
      const s1 = Math.min(len, Math.max(s0 + 1, Math.floor((b + 1) * samplesPerBucket)));
      let minVal = 0;
      let maxVal = 0;
      let sumSq = 0;
      let count = 0;
      let prev = s0 > 0 ? channelL[s0 - 1] : 0;

      for (let i = s0; i < s1; i += stride) {
        const l = channelL[i];
        const r = channelR[i];
        let v = l;

        if (kind === 'bass') {
          const mono = 0.5 * (l + r);
          lpState += 0.22 * (mono - lpState);
          v = lpState * 1.15;
        } else if (kind === 'vocals') {
          const mono = 0.5 * (l + r);
          const side = Math.abs(l - r) * 0.45;
          const centerAtten = Math.max(0.25, 1 - side);
          v = (mono - prev * 0.35) * centerAtten;
        } else if (kind === 'drums') {
          const diff = l - prev;
          v = Math.abs(diff) > 0.08 ? diff * 1.45 : l * 0.45;
        } else if (kind === 'other') {
          const side = 0.5 * (l - r);
          v = side * 1.4 + l * 0.35;
        }

        prev = l;
        const clamped = v > 1 ? 1 : v < -1 ? -1 : v;
        if (clamped < minVal) minVal = clamped;
        if (clamped > maxVal) maxVal = clamped;
        sumSq += clamped * clamped;
        count++;
      }

      mins[b] = minVal;
      maxs[b] = maxVal;
      rms[b] = Math.sqrt(sumSq / Math.max(1, count));
    }
  }

  // Optional 16-band spectrogram matrix computed completely off the UI thread
  if (len > 0 && specCols > 0 && specBands > 0) {
    const win = Math.min(512, Math.max(64, Math.floor(len / specCols)));
    const winStride = Math.max(1, Math.floor(win / 32));
    for (let c = 0; c < specCols; c++) {
      const sampleCenter = Math.floor((c / specCols) * len);
      let winRms = 0;
      let zc = 0;
      let count = 0;
      let prev = 0;
      for (let k = 0; k < win && sampleCenter + k < len; k += winStride) {
        const v = channelL[sampleCenter + k];
        winRms += v * v;
        if ((v >= 0 && prev < 0) || (v < 0 && prev >= 0)) zc++;
        prev = v;
        count++;
      }
      winRms = Math.sqrt(winRms / Math.max(1, count));
      const centroidBand = Math.min(
        specBands - 1,
        Math.floor((zc / Math.max(1, count)) * specBands * 2.2)
      );
      const colOffset = c * specBands;
      for (let band = 0; band < specBands; band++) {
        const dist = Math.abs(band - centroidBand);
        const energy = Math.min(1, winRms * 3.8 * Math.exp(-dist * 0.35));
        specEnergies[colOffset + band] = energy < 0.04 ? 0 : energy;
      }
    }
  }

  if (isShared) {
    Atomics.store(ctrl, CTRL_IDX_STATE, CTRL_STATE_READY);
    if (typeof Atomics.notify === 'function') {
      Atomics.notify(ctrl, CTRL_IDX_STATE);
    }
  } else {
    ctrl[CTRL_IDX_STATE] = CTRL_STATE_READY;
  }
}

const SCALE_SEMITONES: Record<string, number[]> = {
  'A minor': [9, 11, 0, 2, 4, 5, 7],
  'C major': [0, 2, 4, 5, 7, 9, 11],
  'D minor': [2, 4, 5, 7, 9, 10, 0],
  'G major': [7, 9, 11, 0, 2, 4, 6],
  Chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

function detectFundamentalFreq(
  buffer: Float32Array,
  start: number,
  len: number,
  sampleRate: number
): number | null {
  const minLag = Math.floor(sampleRate / 800);
  const maxLag = Math.floor(sampleRate / 65);
  let bestLag = -1;
  let maxCorr = 0;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    let norm1 = 0;
    let norm2 = 0;
    const end = Math.min(start + len - lag, buffer.length - lag);
    for (let i = start; i < end; i += 2) {
      const a = buffer[i];
      const b = buffer[i + lag];
      corr += a * b;
      norm1 += a * a;
      norm2 += b * b;
    }
    const denom = Math.sqrt(norm1 * norm2);
    const normalizedCorr = denom > 0.0001 ? corr / denom : 0;
    if (normalizedCorr > 0.55 && normalizedCorr > maxCorr) {
      maxCorr = normalizedCorr;
      bestLag = lag;
    }
  }

  if (bestLag > 0 && maxCorr > 0.58) {
    return sampleRate / bestLag;
  }
  return null;
}

function findNearestScalePitch(freq: number, scaleName: string): number {
  const validNotes = SCALE_SEMITONES[scaleName] || SCALE_SEMITONES['A minor'];
  const midi = 12 * Math.log2(freq / 440) + 69;
  const currentNote = Math.round(midi);
  const currentOctave = Math.floor(currentNote / 12);

  let minDiff = 999;
  let targetNote = currentNote;
  for (const scaleSemi of validNotes) {
    const candidateMidi = currentOctave * 12 + scaleSemi;
    const diff = Math.abs(candidateMidi - midi);
    if (diff < minDiff) {
      minDiff = diff;
      targetNote = candidateMidi;
    }
    const candAbove = (currentOctave + 1) * 12 + scaleSemi;
    if (Math.abs(candAbove - midi) < minDiff) {
      minDiff = Math.abs(candAbove - midi);
      targetNote = candAbove;
    }
  }
  return 440 * Math.pow(2, (targetNote - 69) / 12);
}

export interface WorkerDspParams {
  sampleRate: number;
  startSec?: number;
  endSec?: number;
  direction?: 'in' | 'out';
  mode?: 'normalize' | 'amplify';
  gainDb?: number;
  gateThresholdDb?: number;
  scale?: string;
  tuneSpeed?: number;
}

export function applyWorkerDspInPlace(
  channels: Float32Array[],
  op: WorkerDspOp,
  params: WorkerDspParams
): void {
  const sr = params.sampleRate || 44100;
  const len = channels[0]?.length || 0;
  if (len === 0) return;

  const s0 = Math.max(0, Math.min(len, Math.floor((params.startSec ?? 0) * sr)));
  const s1 = Math.max(
    s0,
    Math.min(len, Math.floor((params.endSec ?? len / sr) * sr))
  );

  if (op === 'silence') {
    for (let ch = 0; ch < channels.length; ch++) {
      channels[ch].fill(0, s0, s1);
    }
    return;
  }

  if (op === 'fade') {
    const span = Math.max(1, s1 - s0);
    const dir = params.direction || 'in';
    for (let ch = 0; ch < channels.length; ch++) {
      const data = channels[ch];
      for (let i = s0; i < s1; i++) {
        const progress = (i - s0) / span;
        const factor = dir === 'in' ? progress : 1 - progress;
        data[i] *= factor;
      }
    }
    return;
  }

  if (op === 'reverse') {
    for (let ch = 0; ch < channels.length; ch++) {
      const data = channels[ch];
      let left = s0;
      let right = s1 - 1;
      while (left < right) {
        const tmp = data[left];
        data[left] = data[right];
        data[right] = tmp;
        left++;
        right--;
      }
    }
    return;
  }

  if (op === 'invert') {
    for (let ch = 0; ch < channels.length; ch++) {
      const data = channels[ch];
      for (let i = s0; i < s1; i++) {
        data[i] = -data[i];
      }
    }
    return;
  }

  if (op === 'normalize_amplify') {
    const mode = params.mode || 'normalize';
    let multiplier = Math.pow(10, (params.gainDb ?? 3) / 20);
    if (mode === 'normalize') {
      let maxPeak = 0;
      for (let ch = 0; ch < channels.length; ch++) {
        const data = channels[ch];
        for (let i = s0; i < s1; i++) {
          const v = Math.abs(data[i]);
          if (v > maxPeak) maxPeak = v;
        }
      }
      const targetPeak = Math.pow(10, -1 / 20);
      multiplier = maxPeak > 0.0001 ? targetPeak / maxPeak : 1;
    }
    for (let ch = 0; ch < channels.length; ch++) {
      const data = channels[ch];
      for (let i = s0; i < s1; i++) {
        const scaled = data[i] * multiplier;
        data[i] = scaled > 1 ? 1 : scaled < -1 ? -1 : scaled;
      }
    }
    return;
  }

  if (op === 'noise_gate') {
    const gateDb = params.gateThresholdDb ?? -40;
    const thresholdLinear = Math.pow(10, gateDb / 20);
    const windowSize = Math.max(64, Math.floor(sr * 0.012));
    const attackCoeff = Math.exp(-1 / (0.005 * sr));
    const releaseCoeff = Math.exp(-1 / (0.08 * sr));

    for (let ch = 0; ch < channels.length; ch++) {
      const data = channels[ch];
      let gateGain = 1.0;
      for (let i = 0; i < len; i += windowSize) {
        const end = Math.min(i + windowSize, len);
        let sumSq = 0;
        for (let j = i; j < end; j++) {
          sumSq += data[j] * data[j];
        }
        const rms = Math.sqrt(sumSq / Math.max(1, end - i));
        let targetGain = 1.0;
        if (rms < thresholdLinear * 0.4) {
          targetGain = 0.04;
        } else if (rms < thresholdLinear) {
          const ratio = (rms - thresholdLinear * 0.4) / (thresholdLinear * 0.6);
          targetGain = 0.04 + 0.96 * Math.max(0, Math.min(1, ratio));
        }
        for (let j = i; j < end; j++) {
          if (targetGain < gateGain) {
            gateGain = releaseCoeff * gateGain + (1 - releaseCoeff) * targetGain;
          } else {
            gateGain = attackCoeff * gateGain + (1 - attackCoeff) * targetGain;
          }
          data[j] *= gateGain;
        }
      }
    }
    return;
  }

  if (op === 'soft_clip_level') {
    for (let ch = 0; ch < channels.length; ch++) {
      const data = channels[ch];
      let max = 0;
      for (let i = 0; i < len; i++) {
        const v = Math.abs(data[i]);
        if (v > max) max = v;
      }
      const targetCeiling = 0.88;
      const gainFactor = max > 0.05 ? Math.min(2.2, targetCeiling / max) : 1.0;
      for (let i = 0; i < len; i++) {
        let sample = data[i] * gainFactor;
        if (sample > 0.9) sample = 0.9 + 0.1 * Math.tanh((sample - 0.9) * 4);
        else if (sample < -0.9) sample = -0.9 + 0.1 * Math.tanh((sample + 0.9) * 4);
        data[i] = sample;
      }
    }
    return;
  }

  if (op === 'auto_tune') {
    const scale = params.scale || 'A minor';
    const tuneSpeed = params.tuneSpeed ?? 0.85;
    const frameSize = 2048;
    const hopSize = 512;
    const monoSnapshot = new Float32Array(channels[0]);

    for (let ch = 0; ch < channels.length; ch++) {
      const dst = channels[ch];
      for (let i = 0; i < len - frameSize; i += hopSize) {
        const f0 = detectFundamentalFreq(monoSnapshot, i, frameSize, sr);
        if (f0 && f0 >= 65 && f0 <= 800) {
          const targetFreq = findNearestScalePitch(f0, scale);
          const pitchRatio = targetFreq / f0;
          const effectiveRatio = 1 + (pitchRatio - 1) * Math.max(0.2, Math.min(1.0, tuneSpeed));
          const safeWindow = Math.min(hopSize, len - i);
          for (let j = 0; j < safeWindow; j++) {
            const readOffset = j * effectiveRatio;
            const idx0 = Math.floor(i + readOffset);
            const idx1 = Math.min(len - 1, idx0 + 1);
            const frac = readOffset - Math.floor(readOffset);
            if (idx0 < len) {
              const interpolated = dst[idx0] * (1 - frac) + dst[idx1] * frac;
              dst[i + j] = dst[i + j] * 0.25 + interpolated * 0.75;
            }
          }
        }
      }
    }
  }
}

export function scanVocalBeatAlign(
  channel0: Float32Array,
  sampleRate: number,
  currentOffsetSec: number,
  bpm = 112,
  toleranceSec = 1.2
): {
  newOffsetSec: number;
  shiftMs: number;
  alignedBeat: number;
  firstVocalOnsetSec: number;
} {
  const frameSize = Math.max(1, Math.floor(sampleRate * 0.025));
  let firstOnsetInClipSec = 0;
  let prevEnergy = 0;

  for (let i = 0; i < channel0.length - frameSize; i += frameSize) {
    let energy = 0;
    for (let j = 0; j < frameSize; j++) {
      energy += Math.abs(channel0[i + j]);
    }
    energy /= frameSize;
    if (energy > 0.035 && energy > prevEnergy * 1.6) {
      firstOnsetInClipSec = i / sampleRate;
      break;
    }
    prevEnergy = energy * 0.7 + prevEnergy * 0.3;
  }

  const secondsPerBeat = 60 / Math.max(40, Math.min(240, bpm));
  const absoluteOnsetSec = currentOffsetSec + firstOnsetInClipSec;
  const nearestBeatIdx = Math.round(absoluteOnsetSec / secondsPerBeat);
  const targetBeatSec = nearestBeatIdx * secondsPerBeat;
  const deltaSec = targetBeatSec - absoluteOnsetSec;

  let newOffsetSec = currentOffsetSec;
  if (Math.abs(deltaSec) <= toleranceSec) {
    newOffsetSec = Math.max(0, currentOffsetSec + deltaSec);
  }
  const shiftMs = Math.round((newOffsetSec - currentOffsetSec) * 1000);

  return {
    newOffsetSec: Number(newOffsetSec.toFixed(3)),
    shiftMs,
    alignedBeat: nearestBeatIdx + 1,
    firstVocalOnsetSec: Number(firstOnsetInClipSec.toFixed(2)),
  };
}

export function encodeChannelsToWavArrayBuffer(
  channels: Float32Array[],
  sampleRate: number,
  onChunkProgress?: (percent: number, chunkIndex: number, totalChunks: number) => void
): ArrayBuffer {
  const numChannels = Math.max(1, Math.min(2, channels.length));
  const length = channels[0]?.length || 0;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const out = new ArrayBuffer(44 + dataSize);
  const view = new DataView(out);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  const ch0 = channels[0] || new Float32Array(0);
  const ch1 = numChannels > 1 ? channels[1] : ch0;
  const chunkSize = Math.max(65536, sampleRate * 4);
  const totalChunks = Math.max(1, Math.ceil(length / chunkSize));
  let offset = 44;

  for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx++) {
    const start = chunkIdx * chunkSize;
    const end = Math.min(length, start + chunkSize);
    for (let i = start; i < end; i++) {
      const s0 = ch0[i];
      const clamped0 = s0 > 1 ? 1 : s0 < -1 ? -1 : s0;
      view.setInt16(
        offset,
        clamped0 < 0 ? Math.round(clamped0 * 0x8000) : Math.round(clamped0 * 0x7fff),
        true
      );
      offset += 2;
      if (numChannels > 1) {
        const s1 = ch1[i];
        const clamped1 = s1 > 1 ? 1 : s1 < -1 ? -1 : s1;
        view.setInt16(
          offset,
          clamped1 < 0 ? Math.round(clamped1 * 0x8000) : Math.round(clamped1 * 0x7fff),
          true
        );
        offset += 2;
      }
    }
    onChunkProgress?.(
      Math.round(((chunkIdx + 1) / totalChunks) * 100),
      chunkIdx + 1,
      totalChunks
    );
  }

  return out;
}

type WorkerInboundMessage =
  | {
      type: 'render_track_surface';
      jobId: string;
      jobSeq: number;
      bufferKey: string;
      sampleRate: number;
      buckets: number;
      specCols: number;
      specBands: number;
      kind: RenderSurfaceKind;
      channels?: Float32Array[];
      slabBuffer: SharedArrayBuffer | ArrayBuffer;
    }
  | {
      type: 'process_dsp';
      jobId: string;
      op: WorkerDspOp;
      channels: Float32Array[];
      params: WorkerDspParams;
    }
  | {
      type: 'scan_beat_align';
      jobId: string;
      channel0: Float32Array;
      sampleRate: number;
      currentOffsetSec: number;
      bpm: number;
      toleranceSec: number;
    }
  | {
      type: 'encode_wav';
      jobId: string;
      channels: Float32Array[];
      sampleRate: number;
    }
  | {
      type: 'heartbeat_start';
      sessionId: string;
    }
  | {
      type: 'heartbeat_stop';
      sessionId: string;
    };

const workerScope = self as unknown as {
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
  addEventListener: typeof self.addEventListener;
};

const activeWorkerJobs = new Set<string>();
const activeHeartbeatSessions = new Set<string>();
let workerHeartbeatTimer: number | null = null;
let workerHeartbeatSeq = 0;

function emitWorkerHeartbeatNow() {
  workerHeartbeatSeq += 1;
  workerScope.postMessage({
    type: 'worker_heartbeat',
    seq: workerHeartbeatSeq,
    ts: Date.now(),
    activeJobCount: activeWorkerJobs.size,
    activeSessions: Array.from(activeHeartbeatSessions),
  });
}

function syncWorkerHeartbeatLoop() {
  const needsLoop = activeWorkerJobs.size > 0 || activeHeartbeatSessions.size > 0;
  if (needsLoop && workerHeartbeatTimer === null) {
    emitWorkerHeartbeatNow();
    workerHeartbeatTimer = self.setInterval(() => {
      if (activeWorkerJobs.size === 0 && activeHeartbeatSessions.size === 0) {
        if (workerHeartbeatTimer !== null) {
          self.clearInterval(workerHeartbeatTimer);
          workerHeartbeatTimer = null;
        }
        return;
      }
      emitWorkerHeartbeatNow();
    }, 1000) as unknown as number;
  } else if (!needsLoop && workerHeartbeatTimer !== null) {
    self.clearInterval(workerHeartbeatTimer);
    workerHeartbeatTimer = null;
  }
}

if (typeof self !== 'undefined' && typeof self.addEventListener === 'function') {
  self.addEventListener('message', (event: MessageEvent<WorkerInboundMessage>) => {
    const msg = event.data;
    if (!msg) return;

    if (msg.type === 'heartbeat_start') {
      activeHeartbeatSessions.add(msg.sessionId);
      syncWorkerHeartbeatLoop();
      return;
    }

    if (msg.type === 'heartbeat_stop') {
      activeHeartbeatSessions.delete(msg.sessionId);
      syncWorkerHeartbeatLoop();
      return;
    }

    if (msg.type === 'render_track_surface') {
      activeWorkerJobs.add(msg.jobId);
      syncWorkerHeartbeatLoop();
      try {
        if (msg.channels && msg.channels.length > 0) {
          touchPcmRegistry(msg.bufferKey, {
            sampleRate: msg.sampleRate,
            channels: msg.channels,
          });
        }
        const entry = pcmRegistry.get(msg.bufferKey);
        if (!entry) {
          throw new Error(`Missing PCM registration for ${msg.bufferKey}`);
        }
        computeTrackRenderSlab(
          entry.channels,
          entry.sampleRate,
          msg.slabBuffer,
          msg.jobSeq,
          msg.buckets,
          msg.specCols,
          msg.specBands,
          msg.kind
        );

        const isShared =
          typeof SharedArrayBuffer !== 'undefined' &&
          msg.slabBuffer instanceof SharedArrayBuffer;

        if (isShared) {
          workerScope.postMessage({
            type: 'render_track_surface_done',
            jobId: msg.jobId,
            jobSeq: msg.jobSeq,
            slabBuffer: msg.slabBuffer,
          });
        } else {
          workerScope.postMessage(
            {
              type: 'render_track_surface_done',
              jobId: msg.jobId,
              jobSeq: msg.jobSeq,
              slabBuffer: msg.slabBuffer,
            },
            [msg.slabBuffer as ArrayBuffer]
          );
        }
      } catch (err) {
        try {
          const ctrl = new Int32Array(msg.slabBuffer, 0, 1);
          ctrl[CTRL_IDX_STATE] = CTRL_STATE_ERROR;
        } catch {
          // Ignore invalid slab header
        }
        workerScope.postMessage({
          type: 'error',
          jobId: msg.jobId,
          error: err instanceof Error ? err.message : 'Track render worker error.',
        });
      } finally {
        activeWorkerJobs.delete(msg.jobId);
        syncWorkerHeartbeatLoop();
      }
      return;
    }

    if (msg.type === 'process_dsp') {
      activeWorkerJobs.add(msg.jobId);
      syncWorkerHeartbeatLoop();
      try {
        applyWorkerDspInPlace(msg.channels, msg.op, msg.params);
        const transfers: Transferable[] = msg.channels
          .filter(
            (c) =>
              !(typeof SharedArrayBuffer !== 'undefined' && c.buffer instanceof SharedArrayBuffer)
          )
          .map((c) => c.buffer);
        workerScope.postMessage(
          {
            type: 'process_dsp_done',
            jobId: msg.jobId,
            channels: msg.channels,
          },
          transfers
        );
      } catch (err) {
        workerScope.postMessage({
          type: 'error',
          jobId: msg.jobId,
          error: err instanceof Error ? err.message : 'Worker DSP error.',
        });
      } finally {
        activeWorkerJobs.delete(msg.jobId);
        syncWorkerHeartbeatLoop();
      }
      return;
    }

    if (msg.type === 'scan_beat_align') {
      activeWorkerJobs.add(msg.jobId);
      syncWorkerHeartbeatLoop();
      try {
        const result = scanVocalBeatAlign(
          msg.channel0,
          msg.sampleRate,
          msg.currentOffsetSec,
          msg.bpm,
          msg.toleranceSec
        );
        workerScope.postMessage({
          type: 'scan_beat_align_done',
          jobId: msg.jobId,
          result,
        });
      } catch (err) {
        workerScope.postMessage({
          type: 'error',
          jobId: msg.jobId,
          error: err instanceof Error ? err.message : 'Beat align scan failed.',
        });
      } finally {
        activeWorkerJobs.delete(msg.jobId);
        syncWorkerHeartbeatLoop();
      }
      return;
    }

    if (msg.type === 'encode_wav') {
      activeWorkerJobs.add(msg.jobId);
      syncWorkerHeartbeatLoop();
      try {
        const wavBuffer = encodeChannelsToWavArrayBuffer(
          msg.channels,
          msg.sampleRate,
          (percent, chunkIndex, totalChunks) => {
            workerScope.postMessage({
              type: 'encode_wav_progress',
              jobId: msg.jobId,
              percent,
              chunkIndex,
              totalChunks,
            });
            emitWorkerHeartbeatNow();
          }
        );
        workerScope.postMessage(
          {
            type: 'encode_wav_done',
            jobId: msg.jobId,
            wavBuffer,
          },
          [wavBuffer]
        );
      } catch (err) {
        workerScope.postMessage({
          type: 'error',
          jobId: msg.jobId,
          error: err instanceof Error ? err.message : 'Worker WAV encoding failed.',
        });
      } finally {
        activeWorkerJobs.delete(msg.jobId);
        syncWorkerHeartbeatLoop();
      }
    }
  });
}
