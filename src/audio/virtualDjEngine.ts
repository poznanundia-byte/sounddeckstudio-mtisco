// Virtual DJ Pro Web Audio Engine:
// RGB Stacked Waveforms, Stems 2.0 Separation & Stems+FX Targeting, 14 Classic VDJ FX,
// Harmonic Camelot Matching & GeniusDJ Recommender, Auto-BPM Detector, Reverse Cache & 16-Pad Sampler

import { AFRICAN_SOUND_CATALOG, renderAfricanLibraryItemBuffer } from './africanSoundLibrary';
import { renderGrooveBuffer, createNoiseBuffer } from './studioAudio';

export type DeckId = 'A' | 'B';
export type VdjLayoutMode = 'PRO' | 'STARTER' | 'ESSENTIALS' | 'PERFORMANCE' | 'STEMS 2.0';
export type VdjMixerTab = 'AUDIO' | 'VIDEO' | 'SCRATCH' | 'MASTER';
export type VdjEqMode = 'MODERN_STEMS' | 'CLASSIC_EQ';
export type CrossfaderCurve = 'blend' | 'cut' | 'smooth';
export type PadPageMode = 'KEYCUE' | 'HOTCUES' | 'SLICER' | 'STEMS' | 'SAMPLER' | 'LOOPROLL';
export type SideviewTabId = 'Sidelist' | 'Remixes' | 'Sampler' | 'Automix' | 'Karaoke' | 'GeniusDJ';

export type VdjEffectId =
  | 'Backspin'
  | 'Beat Grid'
  | 'BrakeStart'
  | 'Cut'
  | 'Distortion'
  | 'Echo'
  | 'Echo Out'
  | 'Flanger'
  | 'Loop Out'
  | 'Phaser'
  | 'Reverb'
  | 'Scale Down'
  | 'Slip Roll'
  | 'Filter';

export const VDJ_EFFECT_LIST: VdjEffectId[] = [
  'Backspin',
  'Beat Grid',
  'BrakeStart',
  'Cut',
  'Distortion',
  'Echo',
  'Echo Out',
  'Flanger',
  'Loop Out',
  'Phaser',
  'Reverb',
  'Scale Down',
  'Slip Roll',
  'Filter',
];

export interface StemTargetFlags {
  vocals: boolean;
  instruments: boolean;
  drums: boolean;
}

export interface WaveformPeakBucket {
  low: number; // 0..1
  mid: number; // 0..1
  high: number; // 0..1
  peak: number; // 0..1
}

export interface DjCrateTrack {
  id: string;
  title: string;
  artist: string;
  remix: string;
  genre: string;
  bpm: number;
  camelotKey: string;
  durationSec: number;
  year: number;
  album: string;
  rating: number;
  playCount: number;
  firstSeen: string;
  lastPlay: string;
  comment: string;
  folder: 'club' | 'afro' | 'african' | 'offline' | 'cloudlist' | 'local';
  grooveStyle?: 'afro' | 'house' | 'trap';
  africanId?: string;
  offlineId?: string;
  fallbackUrl?: string;
  localBuffer?: AudioBuffer;
  coverHue: number;
  karaokeLines?: { timeSec: number; text: string }[];
}

export const CLUB_CRATE_TRACKS: DjCrateTrack[] = [
  {
    id: 'crate-toxic-lyrikali',
    title: 'Toxic Lyrikali (Extended Club Edit)',
    artist: 'Reminisce',
    remix: 'SoundDeck VIP',
    genre: 'Afro-Fusion / Club',
    bpm: 102.0,
    camelotKey: '05A',
    durationSec: 29.9,
    year: 2026,
    album: 'Global Booth Sessions',
    rating: 5,
    playCount: 4,
    firstSeen: '07:49',
    lastPlay: '07:51',
    comment: 'Clean vocal intro — 16-beat transition anchor',
    folder: 'afro',
    grooveStyle: 'afro',
    coverHue: 205,
    karaokeLines: [
      { timeSec: 0, text: 'Midnight lights across the booth tonight' },
      { timeSec: 4, text: 'Feel the bassline locking with the skyline' },
      { timeSec: 8, text: 'Drop the stems low, bring the crowd up high' },
      { timeSec: 12, text: 'SoundDeck spinning round the world till daylight' },
    ],
  },
  {
    id: 'crate-afro-anthem',
    title: 'Afro-Tech Club Anthem',
    artist: 'SoundDeck Residents',
    remix: 'Mainstage Dub',
    genre: 'Afro-Tech',
    bpm: 122.0,
    camelotKey: '08A',
    durationSec: 24.0,
    year: 2026,
    album: 'Lagos to Berlin Vol. 4',
    rating: 5,
    playCount: 9,
    firstSeen: '06:15',
    lastPlay: '07:42',
    comment: 'Warm sub punch at bar 9',
    folder: 'afro',
    grooveStyle: 'afro',
    coverHue: 28,
    karaokeLines: [
      { timeSec: 0, text: 'Percussion rolling through the velvet dark' },
      { timeSec: 6, text: 'Every heartbeat answers to the kick drum spark' },
    ],
  },
  {
    id: 'crate-tech-house',
    title: 'Peak Hour Tech-House Roller',
    artist: 'Booth 92 Collective',
    remix: 'Warehouse Mix',
    genre: 'Tech-House',
    bpm: 126.0,
    camelotKey: '09A',
    durationSec: 24.0,
    year: 2025,
    album: 'Ibiza Terrace Cuts',
    rating: 4,
    playCount: 6,
    firstSeen: '05:30',
    lastPlay: '07:10',
    comment: 'Great for 8-beat bass swap blend',
    folder: 'club',
    grooveStyle: 'house',
    coverHue: 192,
  },
  {
    id: 'crate-midnight-trap',
    title: 'Afterhours 808 Warehouse',
    artist: 'DJ Vesper',
    remix: 'FestivalFlip',
    genre: 'Trap / Club',
    bpm: 140.0,
    camelotKey: '08A',
    durationSec: 20.0,
    year: 2026,
    album: 'Concrete Subwoofers',
    rating: 5,
    playCount: 11,
    firstSeen: '04:12',
    lastPlay: '07:38',
    comment: 'Half-time double drop ready',
    folder: 'club',
    grooveStyle: 'trap',
    coverHue: 342,
  },
  {
    id: 'crate-lagos-sunset',
    title: 'Lagos Rooftop Percussion',
    artist: 'Kairo & Nala',
    remix: 'Amapiano Log Mix',
    genre: 'Amapiano',
    bpm: 114.0,
    camelotKey: '08B',
    durationSec: 24.0,
    year: 2026,
    album: 'West Coast Golden Hour',
    rating: 5,
    playCount: 7,
    firstSeen: '03:50',
    lastPlay: '06:58',
    comment: 'Log drum breakdown at 0:12',
    folder: 'afro',
    grooveStyle: 'afro',
    coverHue: 42,
    karaokeLines: [
      { timeSec: 0, text: 'Golden palms waving over Victoria Island' },
      { timeSec: 6, text: 'Log drums talking from the sunset skyline' },
    ],
  },
  {
    id: 'crate-global-festival',
    title: 'Tokyo Neon Skyline',
    artist: 'Hana & Koda',
    remix: 'Melodic Progressive',
    genre: 'Melodic Techno',
    bpm: 124.0,
    camelotKey: '06A',
    durationSec: 24.0,
    year: 2026,
    album: 'Shibuya Dawn',
    rating: 4,
    playCount: 3,
    firstSeen: '06:00',
    lastPlay: '06:45',
    comment: 'Long harmonic tail',
    folder: 'cloudlist',
    grooveStyle: 'house',
    coverHue: 270,
  },
  {
    id: 'crate-carnival-latin',
    title: 'Rio Carnival Bassline',
    artist: 'Mateo Silva',
    remix: 'Baile Club Edit',
    genre: 'Latin Club',
    bpm: 105.0,
    camelotKey: '04A',
    durationSec: 24.0,
    year: 2026,
    album: 'Copacabana Heat',
    rating: 4,
    playCount: 5,
    firstSeen: '02:18',
    lastPlay: '05:44',
    comment: 'Ideal for Spinback / Backspin drop',
    folder: 'cloudlist',
    grooveStyle: 'afro',
    coverHue: 14,
  },
  {
    id: 'crate-uk-garage',
    title: 'London Two-Step Midnight',
    artist: 'Sora & Brix',
    remix: 'Skippy VIP',
    genre: 'UK Garage',
    bpm: 132.0,
    camelotKey: '07A',
    durationSec: 22.0,
    year: 2025,
    album: 'Southbank Sub',
    rating: 5,
    playCount: 8,
    firstSeen: '01:09',
    lastPlay: '07:05',
    comment: 'Vocals + Drums stems shine here',
    folder: 'club',
    grooveStyle: 'house',
    coverHue: 158,
  },
  ...AFRICAN_SOUND_CATALOG.slice(0, 10).map((item, idx): DjCrateTrack => {
    const keyMap: Record<string, string> = {
      'A minor': '08A',
      'C minor': '05A',
      'C major': '08B',
      'F minor': '04A',
      'G major': '09B',
      'D minor': '07A',
      'G minor': '06A',
    };
    const key = keyMap[item.musicalKey] || `${String(((idx + 7) % 12) + 1).padStart(2, '0')}A`;
    return {
      id: `crate-${item.id}`,
      title: item.title,
      artist: item.regionOrigin,
      remix: item.category,
      genre: item.genre,
      bpm: item.bpm,
      camelotKey: key,
      durationSec: item.durationSec,
      year: 2026,
      album: 'African Sound Vault',
      rating: 5,
      playCount: 2 + (idx % 5),
      firstSeen: '07:10',
      lastPlay: '07:45',
      comment: item.description,
      folder: 'african',
      africanId: item.id,
      coverHue: (idx * 37 + 20) % 360,
    };
  }),
];

export async function renderCrateTrackBuffer(track: DjCrateTrack): Promise<AudioBuffer> {
  if (track.localBuffer) return track.localBuffer;
  if (track.africanId) {
    const asset = AFRICAN_SOUND_CATALOG.find((a) => a.id === track.africanId);
    if (asset) {
      return renderAfricanLibraryItemBuffer(asset);
    }
  }
  return renderGrooveBuffer(track.grooveStyle || 'afro', track.bpm, 8);
}

// WeakMap cache so each AudioBuffer only computes reversed samples once
const reversedBufferCache = new WeakMap<AudioBuffer, AudioBuffer>();

export function getReversedAudioBuffer(ctx: BaseAudioContext, source: AudioBuffer): AudioBuffer {
  const existing = reversedBufferCache.get(source);
  if (existing) return existing;

  const rev = ctx.createBuffer(source.numberOfChannels, source.length, source.sampleRate);
  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    const srcData = source.getChannelData(ch);
    const dstData = rev.getChannelData(ch);
    const len = srcData.length;
    for (let i = 0; i < len; i++) {
      dstData[i] = srcData[len - 1 - i];
    }
  }
  reversedBufferCache.set(source, rev);
  return rev;
}

// Multi-band RGB waveform peak buckets (red lows, amber/green mids, cyan highs)
const waveformCache = new WeakMap<AudioBuffer, WaveformPeakBucket[]>();

export function computeWaveformPeaks(buffer: AudioBuffer, bucketCount = 480): WaveformPeakBucket[] {
  const cached = waveformCache.get(buffer);
  if (cached && cached.length === bucketCount) return cached;

  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
  const totalSamples = ch0.length;
  const blockSize = Math.max(1, Math.floor(totalSamples / bucketCount));
  const buckets: WaveformPeakBucket[] = [];

  let lpState = 0;
  let prevSample = 0;
  let globalMax = 0.001;

  for (let b = 0; b < bucketCount; b++) {
    const start = b * blockSize;
    const end = Math.min(totalSamples, start + blockSize);
    const step = Math.max(1, Math.floor((end - start) / 48));

    let lowSum = 0;
    let midSum = 0;
    let highSum = 0;
    let peak = 0;
    let count = 0;

    for (let i = start; i < end; i += step) {
      const sample = (ch0[i] + ch1[i]) * 0.5;
      const abs = Math.abs(sample);
      if (abs > peak) peak = abs;

      lpState = lpState * 0.86 + sample * 0.14;
      const high = sample - prevSample;
      const mid = sample - lpState - high * 0.45;
      prevSample = sample;

      lowSum += Math.abs(lpState);
      midSum += Math.abs(mid);
      highSum += Math.abs(high);
      count++;
    }

    const inv = count > 0 ? 1 / count : 1;
    const low = lowSum * inv * 1.45;
    const mid = midSum * inv * 1.5;
    const high = highSum * inv * 1.35;
    if (peak > globalMax) globalMax = peak;

    buckets.push({ low, mid, high, peak });
  }

  const norm = 1 / Math.max(0.1, globalMax);
  const normalized = buckets.map((bk) => ({
    low: Math.min(1, bk.low * norm * 1.6),
    mid: Math.min(1, bk.mid * norm * 1.7),
    high: Math.min(1, bk.high * norm * 1.7),
    peak: Math.min(1, bk.peak * norm),
  }));

  waveformCache.set(buffer, normalized);
  return normalized;
}

// Fast onset-autocorrelation BPM estimator
export function estimateAudioBpm(buffer: AudioBuffer, fallbackBpm = 120): number {
  try {
    const data = buffer.getChannelData(0);
    const sr = buffer.sampleRate;
    const frameSize = Math.floor(sr * 0.02);
    const maxFrames = Math.min(Math.floor(data.length / frameSize), 2000);
    if (maxFrames < 100) return fallbackBpm;

    const env = new Float32Array(maxFrames);
    for (let f = 0; f < maxFrames; f++) {
      let sum = 0;
      const offset = f * frameSize;
      for (let i = 0; i < frameSize; i += 4) {
        const s = data[offset + i];
        sum += s * s;
      }
      env[f] = Math.sqrt(sum / (frameSize / 4));
    }

    const flux = new Float32Array(maxFrames);
    for (let f = 1; f < maxFrames; f++) {
      flux[f] = Math.max(0, env[f] - env[f - 1]);
    }

    const envRate = sr / frameSize;
    const minLag = Math.floor((60 / 165) * envRate);
    const maxLag = Math.ceil((60 / 80) * envRate);

    let bestLag = Math.round((60 / fallbackBpm) * envRate);
    let bestScore = -1;

    for (let lag = minLag; lag <= maxLag; lag++) {
      let score = 0;
      for (let i = 0; i < maxFrames - lag; i++) {
        score += flux[i] * flux[i + lag];
      }
      if (score > bestScore) {
        bestScore = score;
        bestLag = lag;
      }
    }

    const bpm = Math.round((60 * envRate) / bestLag);
    if (bpm >= 75 && bpm <= 170) return bpm;
    return fallbackBpm;
  } catch {
    return fallbackBpm;
  }
}

export const CAMELOT_WHEEL_SEGMENTS: {
  num: number;
  minorKey: string;
  majorKey: string;
  minorNote: string;
  majorNote: string;
}[] = [
  { num: 12, minorKey: '12A', majorKey: '12B', minorNote: 'Dbm', majorNote: 'E' },
  { num: 1, minorKey: '01A', majorKey: '01B', minorNote: 'Abm', majorNote: 'B' },
  { num: 2, minorKey: '02A', majorKey: '02B', minorNote: 'Ebm', majorNote: 'F#' },
  { num: 3, minorKey: '03A', majorKey: '03B', minorNote: 'Bbm', majorNote: 'Db' },
  { num: 4, minorKey: '04A', majorKey: '04B', minorNote: 'Fm', majorNote: 'Ab' },
  { num: 5, minorKey: '05A', majorKey: '05B', minorNote: 'Cm', majorNote: 'Eb' },
  { num: 6, minorKey: '06A', majorKey: '06B', minorNote: 'Gm', majorNote: 'Bb' },
  { num: 7, minorKey: '07A', majorKey: '07B', minorNote: 'Dm', majorNote: 'F' },
  { num: 8, minorKey: '08A', majorKey: '08B', minorNote: 'Am', majorNote: 'C' },
  { num: 9, minorKey: '09A', majorKey: '09B', minorNote: 'Em', majorNote: 'G' },
  { num: 10, minorKey: '10A', majorKey: '10B', minorNote: 'Bm', majorNote: 'D' },
  { num: 11, minorKey: '11A', majorKey: '11B', minorNote: 'F#m', majorNote: 'A' },
];

export function parseCamelotKey(key: string): { num: number; mode: 'A' | 'B' } | null {
  const m = /^0?(\d{1,2})([AB])$/i.exec(key.trim());
  if (!m) return null;
  const num = Number(m[1]);
  const mode = m[2].toUpperCase() as 'A' | 'B';
  if (num < 1 || num > 12) return null;
  return { num, mode };
}

export function getHarmonicRelation(
  keyA: string,
  keyB: string
): {
  compatible: boolean;
  label: string;
  tier: 'perfect' | 'smooth' | 'energy' | 'clash';
} {
  const a = parseCamelotKey(keyA);
  const b = parseCamelotKey(keyB);
  if (!a || !b) return { compatible: false, label: 'Unanalyzed', tier: 'clash' };

  const diff = (b.num - a.num + 12) % 12;
  if (diff === 0 && a.mode === b.mode) {
    return { compatible: true, label: 'Perfect Key Lock', tier: 'perfect' };
  }
  if (diff === 0 && a.mode !== b.mode) {
    return { compatible: true, label: 'Relative Maj/Min', tier: 'smooth' };
  }
  if ((diff === 1 || diff === 11) && a.mode === b.mode) {
    return { compatible: true, label: 'Smooth ±1 Blend', tier: 'smooth' };
  }
  if ((diff === 2 || diff === 7) && a.mode === b.mode) {
    return { compatible: true, label: `Energy Boost (+${diff})`, tier: 'energy' };
  }
  return { compatible: false, label: 'Key Clash', tier: 'clash' };
}

export function stepCamelotKey(key: string, steps: number): string {
  const parsed = parseCamelotKey(key);
  if (!parsed) return '08A';
  const nextNum = ((parsed.num - 1 + steps + 120) % 12) + 1;
  return `${String(nextNum).padStart(2, '0')}${parsed.mode}`;
}

// 16-Pad VirtualDJ Performance Sampler Bank (Pure Procedural Web Audio)
export type SamplerDropId =
  | 'shout'
  | 'airhorn'
  | 'siren'
  | 'sub_drop'
  | 'spinback'
  | 'riser'
  | 'impact'
  | 'rim_roll'
  | 'hype_chord'
  | 'laser'
  | 'scratch_chirp'
  | 'cowbell'
  | '808_boom'
  | 'clap_stack'
  | 'vocal_hey'
  | 'crash';

export interface SamplerDropPad {
  id: SamplerDropId;
  label: string;
  hotkey: string;
  accent: 'red' | 'cyan' | 'amber' | 'emerald';
}

export const SAMPLER_DROP_PADS: SamplerDropPad[] = [
  { id: 'shout', label: 'shout', hotkey: 'Q', accent: 'cyan' },
  { id: 'airhorn', label: 'Club Horn', hotkey: 'W', accent: 'red' },
  { id: 'siren', label: 'Dub Siren', hotkey: 'E', accent: 'amber' },
  { id: 'sub_drop', label: '808 Drop', hotkey: 'R', accent: 'red' },
  { id: 'spinback', label: 'Spinback', hotkey: 'A', accent: 'cyan' },
  { id: 'riser', label: 'Sweep Up', hotkey: 'S', accent: 'emerald' },
  { id: 'impact', label: 'Boom Hit', hotkey: 'D', accent: 'red' },
  { id: 'rim_roll', label: 'Snare Roll', hotkey: 'F', accent: 'amber' },
  { id: 'hype_chord', label: 'Rave Stab', hotkey: '1', accent: 'cyan' },
  { id: 'laser', label: 'Sci-Fi Zp', hotkey: '2', accent: 'emerald' },
  { id: 'scratch_chirp', label: 'Chirp Cut', hotkey: '3', accent: 'red' },
  { id: 'cowbell', label: '808 Bell', hotkey: '4', accent: 'amber' },
  { id: '808_boom', label: 'Sub Kick', hotkey: '5', accent: 'red' },
  { id: 'clap_stack', label: 'Crowd Clap', hotkey: '6', accent: 'cyan' },
  { id: 'vocal_hey', label: 'Hey! Chant', hotkey: '7', accent: 'amber' },
  { id: 'crash', label: 'Crash Cym', hotkey: '8', accent: 'emerald' },
];

export function triggerSamplerDrop(
  ctx: AudioContext,
  destination: AudioNode,
  id: SamplerDropId,
  volume = 0.85
): void {
  const now = ctx.currentTime;
  const master = ctx.createGain();
  master.gain.setValueAtTime(volume, now);
  master.connect(destination);

  switch (id) {
    case 'shout':
    case 'vocal_hey': {
      // Formant synth crowd "HEY / SHOUT" burst
      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, 0.28);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(id === 'shout' ? 1450 : 1850, now);
      bp.Q.setValueAtTime(3.2, now);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.65, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      noise.connect(bp).connect(ng).connect(master);
      noise.start(now);

      [220, 330, 440].forEach((f) => {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f, now);
        osc.frequency.exponentialRampToValueAtTime(f * 0.72, now + 0.22);
        const fBp = ctx.createBiquadFilter();
        fBp.type = 'bandpass';
        fBp.frequency.setValueAtTime(1100, now);
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.24, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.connect(fBp).connect(og).connect(master);
        osc.start(now);
        osc.stop(now + 0.26);
      });
      break;
    }
    case 'airhorn': {
      [349.23, 440, 523.25].forEach((freq) => {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.linearRampToValueAtTime(freq * 0.96, now + 0.45);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(3400, now);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.24, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
        osc.connect(lp).connect(g).connect(master);
        osc.start(now);
        osc.stop(now + 0.5);
      });
      break;
    }
    case 'siren': {
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(720, now);
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(8, now);
      lfoGain.gain.setValueAtTime(220, now);
      lfo.connect(lfoGain).connect(osc.frequency);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.38, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
      osc.connect(g).connect(master);
      lfo.start(now);
      osc.start(now);
      lfo.stop(now + 0.75);
      osc.stop(now + 0.75);
      break;
    }
    case 'sub_drop':
    case '808_boom': {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(id === '808_boom' ? 145 : 110, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + (id === '808_boom' ? 0.45 : 0.85));
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.95, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + (id === '808_boom' ? 0.55 : 0.95));
      osc.connect(g).connect(master);
      osc.start(now);
      osc.stop(now + 1.0);
      break;
    }
    case 'spinback':
    case 'scratch_chirp': {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(id === 'scratch_chirp' ? 920 : 780, now);
      osc.frequency.exponentialRampToValueAtTime(120, now + 0.14);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.22);
      osc.frequency.exponentialRampToValueAtTime(65, now + 0.36);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1350, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.55, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      osc.connect(bp).connect(g).connect(master);
      osc.start(now);
      osc.stop(now + 0.4);
      break;
    }
    case 'riser': {
      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, 1.3);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.setValueAtTime(4.5, now);
      bp.frequency.setValueAtTime(280, now);
      bp.frequency.exponentialRampToValueAtTime(5200, now + 1.15);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.04, now);
      g.gain.linearRampToValueAtTime(0.55, now + 1.05);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
      noise.connect(bp).connect(g).connect(master);
      noise.start(now);
      break;
    }
    case 'impact': {
      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, 0.7);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1600, now);
      lp.frequency.exponentialRampToValueAtTime(120, now + 0.65);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.6, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
      noise.connect(lp).connect(ng).connect(master);
      noise.start(now);

      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(95, now);
      sub.frequency.exponentialRampToValueAtTime(36, now + 0.45);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.9, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
      sub.connect(sg).connect(master);
      sub.start(now);
      sub.stop(now + 0.55);
      break;
    }
    case 'rim_roll':
    case 'clap_stack': {
      [0, 0.06, 0.12, 0.19, 0.24, 0.29, 0.34, 0.39].forEach((off, i) => {
        if (id === 'clap_stack') {
          const ns = ctx.createBufferSource();
          ns.buffer = createNoiseBuffer(ctx, 0.12);
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(1600 + i * 90, now + off);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.32, now + off);
          g.gain.exponentialRampToValueAtTime(0.001, now + off + 0.11);
          ns.connect(bp).connect(g).connect(master);
          ns.start(now + off);
        } else {
          const osc = ctx.createOscillator();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(240 + i * 18, now + off);
          osc.frequency.exponentialRampToValueAtTime(120, now + off + 0.05);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.32 + i * 0.05, now + off);
          g.gain.exponentialRampToValueAtTime(0.001, now + off + 0.06);
          osc.connect(g).connect(master);
          osc.start(now + off);
          osc.stop(now + off + 0.07);
        }
      });
      break;
    }
    case 'hype_chord': {
      [220, 261.63, 329.63, 440].forEach((freq) => {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(3200, now);
        lp.frequency.exponentialRampToValueAtTime(650, now + 0.35);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.22, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
        osc.connect(lp).connect(g).connect(master);
        osc.start(now);
        osc.stop(now + 0.4);
      });
      break;
    }
    case 'laser': {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(2400, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.32);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.42, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(g).connect(master);
      osc.start(now);
      osc.stop(now + 0.36);
      break;
    }
    case 'cowbell': {
      [540, 800].forEach((freq) => {
        const osc = ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.setValueAtTime(freq, now);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1050, now);
        bp.Q.setValueAtTime(2.5, now);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.26, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.connect(bp).connect(g).connect(master);
        osc.start(now);
        osc.stop(now + 0.25);
      });
      break;
    }
    case 'crash': {
      const ns = ctx.createBufferSource();
      ns.buffer = createNoiseBuffer(ctx, 1.4);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(4200, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.48, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.35);
      ns.connect(hp).connect(g).connect(master);
      ns.start(now);
      break;
    }
  }
}

export function formatDjTime(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe % 1) * 10);
  return `${mins}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function getCrossfaderGains(x: number, curve: CrossfaderCurve): { gainA: number; gainB: number } {
  const clamped = Math.max(0, Math.min(1, x));
  if (curve === 'cut') {
    const gainA = clamped < 0.94 ? (clamped < 0.06 ? 1 : Math.min(1, (1 - clamped) * 1.55)) : 0;
    const gainB = clamped > 0.06 ? (clamped > 0.94 ? 1 : Math.min(1, clamped * 1.55)) : 0;
    return { gainA, gainB };
  }
  if (curve === 'smooth') {
    return {
      gainA: 1 - clamped,
      gainB: clamped,
    };
  }
  return {
    gainA: Math.cos(clamped * Math.PI * 0.5),
    gainB: Math.sin(clamped * Math.PI * 0.5),
  };
}
