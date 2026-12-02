import type { StemRole } from './stemIsolationGraph';

// WeakMap-backed downsampled peak/RMS mipmap cache so DAW timelines & stem visualizers
// render instantaneously (< 0.2ms) without scanning multi-million sample AudioBuffers on every frame.

export interface WaveformMipmap {
  buckets: number;
  mins: Float32Array;
  maxs: Float32Array;
  rms: Float32Array;
}

const mipmapCache = new WeakMap<AudioBuffer, Map<string, WaveformMipmap>>();

export function getAudioBufferMipmap(
  buffer: AudioBuffer,
  targetBuckets = 2048,
  stemRole?: StemRole
): WaveformMipmap {
  const key = stemRole || 'full';
  let roleMap = mipmapCache.get(buffer);
  const existing = roleMap?.get(key);
  if (existing && existing.buckets >= targetBuckets) {
    return existing;
  }

  const channelL = buffer.getChannelData(0);
  const channelR = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : channelL;
  const len = channelL.length;
  const buckets = Math.max(64, Math.min(4096, targetBuckets));
  const mins = new Float32Array(buckets);
  const maxs = new Float32Array(buckets);
  const rms = new Float32Array(buckets);

  if (len > 0) {
    const samplesPerBucket = len / buckets;
    // Cap inner sample reads per bucket to 24 so computing mipmap takes < 1ms even for 10-min tracks
    const stride = Math.max(1, Math.floor(samplesPerBucket / 24));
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

        if (stemRole === 'bass') {
          const mono = 0.5 * (l + r);
          lpState += 0.22 * (mono - lpState);
          v = lpState * 1.15;
        } else if (stemRole === 'vocals') {
          const mono = 0.5 * (l + r);
          const side = Math.abs(l - r) * 0.45;
          const centerAtten = Math.max(0.25, 1 - side);
          v = (mono - prev * 0.35) * centerAtten;
        } else if (stemRole === 'drums') {
          const diff = l - prev;
          v = Math.abs(diff) > 0.08 ? diff * 1.45 : l * 0.45;
        } else if (stemRole === 'other') {
          const side = 0.5 * (l - r);
          v = side * 1.4 + l * 0.35;
        }

        prev = l;
        const clamped = Math.max(-1, Math.min(1, v));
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

  const mipmap: WaveformMipmap = { buckets, mins, maxs, rms };
  if (!roleMap) {
    roleMap = new Map();
    mipmapCache.set(buffer, roleMap);
  }
  roleMap.set(key, mipmap);
  return mipmap;
}
