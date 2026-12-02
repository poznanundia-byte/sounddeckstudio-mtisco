import type { StemRole } from '../audio/stemIsolationGraph';

// Structured Shared-Buffer Memory Layout for UI <-> DAW WebWorker track rendering.
// Uses SharedArrayBuffer + Atomics when crossOriginIsolated is enabled, and identically
// structured zero-copy Transferable ArrayBuffer ping-pong slabs otherwise.

export const CTRL_HEADER_INTS = 8;
export const CTRL_HEADER_BYTES = CTRL_HEADER_INTS * Int32Array.BYTES_PER_ELEMENT; // 32 bytes

export const CTRL_IDX_STATE = 0; // 0 = IDLE, 1 = WORKING, 2 = READY, -1 = ERROR
export const CTRL_IDX_JOB_SEQ = 1;
export const CTRL_IDX_BUCKETS = 2;
export const CTRL_IDX_SPEC_COLS = 3;
export const CTRL_IDX_SPEC_BANDS = 4;
export const CTRL_IDX_SAMPLE_COUNT = 5;
export const CTRL_IDX_CHANNELS = 6;
export const CTRL_IDX_SAMPLE_RATE = 7;

export const CTRL_STATE_IDLE = 0;
export const CTRL_STATE_WORKING = 1;
export const CTRL_STATE_READY = 2;
export const CTRL_STATE_ERROR = -1;

export type RenderSurfaceKind = StemRole | 'full';

export type WorkerDspOp =
  | 'noise_gate'
  | 'soft_clip_level'
  | 'auto_tune'
  | 'fade'
  | 'reverse'
  | 'invert'
  | 'normalize_amplify'
  | 'silence';

export interface WorkerHeartbeatEvent {
  type: 'worker_heartbeat';
  seq: number;
  ts: number;
  activeJobCount: number;
  activeSessions: string[];
}

export interface RenderSlabViews {
  buffer: SharedArrayBuffer | ArrayBuffer;
  isShared: boolean;
  ctrl: Int32Array;
  mins: Float32Array;
  maxs: Float32Array;
  rms: Float32Array;
  specEnergies: Float32Array;
  buckets: number;
  specCols: number;
  specBands: number;
}

export function computeRenderSlabByteLength(
  buckets: number,
  specCols: number,
  specBands = 16
): number {
  const floatCount = buckets * 3 + specCols * specBands;
  return CTRL_HEADER_BYTES + floatCount * Float32Array.BYTES_PER_ELEMENT;
}

export function createRenderSlabBuffer(
  buckets: number,
  specCols: number,
  specBands = 16,
  preferShared = true
): SharedArrayBuffer | ArrayBuffer {
  const byteLength = computeRenderSlabByteLength(buckets, specCols, specBands);
  const canUseShared =
    preferShared &&
    typeof SharedArrayBuffer !== 'undefined' &&
    typeof globalThis !== 'undefined' &&
    Boolean((globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated);

  if (canUseShared) {
    return new SharedArrayBuffer(byteLength);
  }
  return new ArrayBuffer(byteLength);
}

export function mapRenderSlabViews(
  buffer: SharedArrayBuffer | ArrayBuffer,
  buckets: number,
  specCols: number,
  specBands = 16
): RenderSlabViews {
  const isShared =
    typeof SharedArrayBuffer !== 'undefined' && buffer instanceof SharedArrayBuffer;
  const ctrl = new Int32Array(buffer, 0, CTRL_HEADER_INTS);

  const minsOffset = CTRL_HEADER_BYTES;
  const maxsOffset = minsOffset + buckets * Float32Array.BYTES_PER_ELEMENT;
  const rmsOffset = maxsOffset + buckets * Float32Array.BYTES_PER_ELEMENT;
  const specOffset = rmsOffset + buckets * Float32Array.BYTES_PER_ELEMENT;

  const mins = new Float32Array(buffer, minsOffset, buckets);
  const maxs = new Float32Array(buffer, maxsOffset, buckets);
  const rms = new Float32Array(buffer, rmsOffset, buckets);
  const specEnergies = new Float32Array(buffer, specOffset, Math.max(0, specCols * specBands));

  return {
    buffer,
    isShared,
    ctrl,
    mins,
    maxs,
    rms,
    specEnergies,
    buckets,
    specCols,
    specBands,
  };
}
