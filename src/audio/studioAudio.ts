// Web Audio API Synthesizer, WAV Encoder, and Multi-Track DSP Utilities
import type { GenreKitId } from './genreKits';
import type { BeatStepDetail, PadMelodyNote } from '../types/studioPro';
import { registerAudioContextForOutput } from './audioOutputManager';

export const MAX_STUDIO_MASTER_GAIN = 3.0;

export type DrumPadId =
  | 'kick808'
  | 'snare'
  | 'clap'
  | 'hihatClosed'
  | 'hihatOpen'
  | 'logDrum'
  | 'rimshot'
  | 'shaker'
  | 'subBass'
  | 'rhodesC'
  | 'rhodesF'
  | 'rhodesG'
  | 'pluck'
  | 'brass'
  | 'airhorn'
  | 'scratch'
  | 'nyatiti'
  | 'talkingDrum'
  | 'djembe'
  | 'tabla'
  | 'darbuka'
  | 'steelpan'
  | 'marimba'
  | 'vocalChop'
  | 'isukuti'
  | 'kayamba'
  | 'orutu'
  | 'mbira'
  | 'udu'
  | 'kora'
  | 'sitar'
  | 'taiko';

export type GlobalGrooveStyle =
  | 'afro'
  | 'house'
  | 'trap'
  | 'gengetone'
  | 'urbantone'
  | 'benga'
  | 'amapiano'
  | 'drill'
  | 'gospel'
  | 'reggae'
  | 'dancehall'
  | 'bongo'
  | 'soukous'
  | 'reggaeton'
  | 'boombap'
  | 'arabic'
  | 'desi'
  | 'lofi'
  | 'kapuka'
  | 'mugithi'
  | 'ohangla'
  | 'chakacha'
  | 'highlife'
  | 'gqom'
  | 'baile'
  | 'garage';

export interface DrumPadConfig {
  id: DrumPadId;
  label: string;
  keyBind: string;
  category: 'drums' | 'melodic' | 'fx';
  group: 'core' | 'world';
  originGroup?: 'core' | 'kenya' | 'global';
  regionHint?: string;
}

export const DRUM_PADS: DrumPadConfig[] = [
  { id: 'kick808', label: '808 Kick', keyBind: '1', category: 'drums', group: 'core', originGroup: 'core' },
  { id: 'snare', label: 'Snare', keyBind: '2', category: 'drums', group: 'core', originGroup: 'core' },
  { id: 'clap', label: 'Studio Clap', keyBind: '3', category: 'drums', group: 'core', originGroup: 'core' },
  { id: 'hihatClosed', label: 'Closed Hat', keyBind: '4', category: 'drums', group: 'core', originGroup: 'core' },
  { id: 'hihatOpen', label: 'Open Hat', keyBind: 'Q', category: 'drums', group: 'core', originGroup: 'core' },
  { id: 'logDrum', label: 'Afro Log', keyBind: 'W', category: 'drums', group: 'core', originGroup: 'core' },
  { id: 'rimshot', label: 'Rimshot', keyBind: 'E', category: 'drums', group: 'core', originGroup: 'core' },
  { id: 'shaker', label: 'Shaker', keyBind: 'R', category: 'drums', group: 'core', originGroup: 'core' },
  { id: 'subBass', label: 'Sub Bass', keyBind: 'A', category: 'melodic', group: 'core', originGroup: 'core' },
  { id: 'rhodesC', label: 'Chord Am7', keyBind: 'S', category: 'melodic', group: 'core', originGroup: 'core' },
  { id: 'rhodesF', label: 'Chord Fmaj7', keyBind: 'D', category: 'melodic', group: 'core', originGroup: 'core' },
  { id: 'rhodesG', label: 'Chord G6', keyBind: 'F', category: 'melodic', group: 'core', originGroup: 'core' },
  { id: 'pluck', label: 'Afro Pluck', keyBind: 'Z', category: 'melodic', group: 'core', originGroup: 'core' },
  { id: 'brass', label: 'Brass Stab', keyBind: 'X', category: 'melodic', group: 'core', originGroup: 'core' },
  { id: 'airhorn', label: 'DJ Horn', keyBind: 'C', category: 'fx', group: 'core', originGroup: 'core' },
  { id: 'scratch', label: 'Vinyl Cut', keyBind: 'V', category: 'fx', group: 'core', originGroup: 'core' },
  // Kenya, East Africa & Pan-African Pads (8)
  { id: 'nyatiti', label: 'Nyatiti Lyre', keyBind: '5', category: 'melodic', group: 'world', originGroup: 'kenya', regionHint: 'Kenya' },
  { id: 'isukuti', label: 'Isukuti Drum', keyBind: '9', category: 'drums', group: 'world', originGroup: 'kenya', regionHint: 'Kenya · West' },
  { id: 'kayamba', label: 'Kayamba Reed', keyBind: '0', category: 'drums', group: 'world', originGroup: 'kenya', regionHint: 'Kenya · Coast' },
  { id: 'orutu', label: 'Orutu Fiddle', keyBind: 'H', category: 'melodic', group: 'world', originGroup: 'kenya', regionHint: 'Kenya · Nyanza' },
  { id: 'marimba', label: 'Marimba / Kalimba', keyBind: '8', category: 'melodic', group: 'world', originGroup: 'kenya', regionHint: 'East Africa' },
  { id: 'mbira', label: 'Mbira Tines', keyBind: 'J', category: 'melodic', group: 'world', originGroup: 'kenya', regionHint: 'Africa' },
  { id: 'talkingDrum', label: 'Talking Drum', keyBind: '6', category: 'drums', group: 'world', originGroup: 'kenya', regionHint: 'West Africa' },
  { id: 'djembe', label: 'Djembe Slap', keyBind: '7', category: 'drums', group: 'world', originGroup: 'kenya', regionHint: 'Pan-Africa' },
  // Global World Percussion & Melodic Pads (8)
  { id: 'udu', label: 'Udu Clay Pot', keyBind: 'K', category: 'drums', group: 'world', originGroup: 'global', regionHint: 'West Africa' },
  { id: 'kora', label: 'Kora Harp', keyBind: 'L', category: 'melodic', group: 'world', originGroup: 'global', regionHint: 'Mande / Global' },
  { id: 'tabla', label: 'Tabla Na/Tin', keyBind: 'T', category: 'drums', group: 'world', originGroup: 'global', regionHint: 'South Asia' },
  { id: 'sitar', label: 'Sitar Twang', keyBind: 'N', category: 'melodic', group: 'world', originGroup: 'global', regionHint: 'South Asia' },
  { id: 'darbuka', label: 'Darbuka Doum', keyBind: 'Y', category: 'drums', group: 'world', originGroup: 'global', regionHint: 'MENA' },
  { id: 'steelpan', label: 'Steelpan Bell', keyBind: 'U', category: 'melodic', group: 'world', originGroup: 'global', regionHint: 'Caribbean' },
  { id: 'taiko', label: 'Taiko Festival', keyBind: 'M', category: 'drums', group: 'world', originGroup: 'global', regionHint: 'East Asia' },
  { id: 'vocalChop', label: 'Global Vox Chop', keyBind: 'G', category: 'fx', group: 'world', originGroup: 'global', regionHint: 'Global' },
];

let sharedCtx: AudioContext | null = null;
let sharedAnalyser: AnalyserNode | null = null;
let sharedMasterBus: GainNode | null = null;
let sharedMasterLimiter: DynamicsCompressorNode | null = null;
let sharedMediaPreBus: GainNode | null = null;
let sharedMediaDryGain: GainNode | null = null;
let sharedKaraokeWetGain: GainNode | null = null;
let sharedMediaCaptureDest: MediaStreamAudioDestinationNode | null = null;
let sharedCaptureKeepAliveOsc: OscillatorNode | null = null;
let karaokeSuppressionActive = false;
let currentStudioMasterGain = 1.0;
const connectedMediaElements = new WeakSet<HTMLMediaElement>();

export function isWebAudioSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  );
}

export function peekAudioContext(): AudioContext | null {
  return sharedCtx;
}

export function getAudioContext(): AudioContext {
  if (!sharedCtx) {
    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;
    if (!AudioCtx) {
      throw new Error('Web Audio API unavailable in this browser');
    }
    sharedCtx = new AudioCtx();
    registerAudioContextForOutput(sharedCtx);
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

export async function ensureStudioAudioResumed(): Promise<boolean> {
  if (!isWebAudioSupported()) return false;
  try {
    const ctx = getAudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    return ctx.state === 'running';
  } catch {
    return false;
  }
}

export function getStudioMasterNode(ctx?: AudioContext): AudioNode {
  const activeCtx = ctx || getAudioContext();
  if (activeCtx !== sharedCtx) {
    return activeCtx.destination;
  }
  if (!sharedMasterBus || !sharedMasterLimiter || !sharedAnalyser) {
    sharedMasterBus = activeCtx.createGain();
    sharedMasterBus.gain.value = currentStudioMasterGain;

    // Master brickwall safety limiter to prevent digital clipping (> 0 dBFS) even at 300% boost
    sharedMasterLimiter = activeCtx.createDynamicsCompressor();
    sharedMasterLimiter.threshold.value = -1.0;
    sharedMasterLimiter.knee.value = 0.0;
    sharedMasterLimiter.ratio.value = 20.0;
    sharedMasterLimiter.attack.value = 0.001;
    sharedMasterLimiter.release.value = 0.08;

    sharedAnalyser = activeCtx.createAnalyser();
    sharedAnalyser.fftSize = 128;
    sharedAnalyser.smoothingTimeConstant = 0.78;

    sharedMasterBus.connect(sharedMasterLimiter);
    sharedMasterLimiter.connect(sharedAnalyser);
    sharedAnalyser.connect(activeCtx.destination);
  }
  return sharedMasterBus;
}

export function getStudioMasterGain(): number {
  return currentStudioMasterGain;
}

export function setStudioMasterGain(gain: number): void {
  const clamped = Math.max(0, Math.min(MAX_STUDIO_MASTER_GAIN, gain));
  currentStudioMasterGain = clamped;
  if (sharedMasterBus && sharedCtx) {
    try {
      sharedMasterBus.gain.setTargetAtTime(clamped, sharedCtx.currentTime, 0.015);
    } catch {
      sharedMasterBus.gain.value = clamped;
    }
  }
}

export function getStudioMasterLimiterNode(): DynamicsCompressorNode | null {
  if (!sharedCtx) return null;
  getStudioMasterNode(sharedCtx);
  return sharedMasterLimiter;
}

export function getStudioMasterLimiterReductionDb(): number {
  return sharedMasterLimiter ? sharedMasterLimiter.reduction : 0;
}

function getMediaPlaybackBus(ctx: AudioContext): AudioNode {
  const master = getStudioMasterNode(ctx);
  if (ctx !== sharedCtx) return master;
  if (sharedMediaPreBus && sharedMediaDryGain && sharedKaraokeWetGain) {
    return sharedMediaPreBus;
  }

  sharedMediaPreBus = ctx.createGain();
  sharedMediaPreBus.gain.value = 1.0;

  // 1. Dry bypass branch
  sharedMediaDryGain = ctx.createGain();
  sharedMediaDryGain.gain.value = karaokeSuppressionActive ? 0.0 : 1.0;
  sharedMediaPreBus.connect(sharedMediaDryGain);
  sharedMediaDryGain.connect(master);

  // 2. Real-time Karaoke Vocal Suppression DSP branch:
  //    - Mid-Side (L - R) phase cancellation above 175Hz strips center-panned lead vocals
  //    - Low-pass mono sum (< 175Hz) preserves sub-bass, 808s, and kick drums
  //    - Gentle notched mono bed keeps mono mixes audible while suppressing vocal formants (1kHz-3kHz)
  sharedKaraokeWetGain = ctx.createGain();
  sharedKaraokeWetGain.gain.value = karaokeSuppressionActive ? 1.0 : 0.0;

  const splitter = ctx.createChannelSplitter(2);
  const merger = ctx.createChannelMerger(2);
  sharedMediaPreBus.connect(splitter);

  // Side difference: L + (-1 * R) cancels center-panned lead vocals
  const sideSum = ctx.createGain();
  sideSum.gain.value = 1.0;
  const rightInvert = ctx.createGain();
  rightInvert.gain.value = -1.0;
  splitter.connect(sideSum, 0);
  splitter.connect(rightInvert, 1);
  rightInvert.connect(sideSum);

  const sideHighpass = ctx.createBiquadFilter();
  sideHighpass.type = 'highpass';
  sideHighpass.frequency.value = 175;
  sideHighpass.Q.value = 0.707;

  const sideOutL = ctx.createGain();
  sideOutL.gain.value = 0.92;
  const sideOutR = ctx.createGain();
  sideOutR.gain.value = -0.92;
  sideSum.connect(sideHighpass);
  sideHighpass.connect(sideOutL);
  sideHighpass.connect(sideOutR);
  sideOutL.connect(merger, 0, 0);
  sideOutR.connect(merger, 0, 1);

  // Bass preservation (< 175Hz) keeps rhythm & low end punchy
  const midLowSum = ctx.createGain();
  midLowSum.gain.value = 0.5;
  splitter.connect(midLowSum, 0);
  splitter.connect(midLowSum, 1);

  const bassLowpass = ctx.createBiquadFilter();
  bassLowpass.type = 'lowpass';
  bassLowpass.frequency.value = 175;
  bassLowpass.Q.value = 0.707;
  midLowSum.connect(bassLowpass);
  bassLowpass.connect(merger, 0, 0);
  bassLowpass.connect(merger, 0, 1);

  // Mono-safe vocal-formant notch bed so strictly mono streams still keep rhythm softly
  const monoBedGain = ctx.createGain();
  monoBedGain.gain.value = 0.16;
  const notch1 = ctx.createBiquadFilter();
  notch1.type = 'peaking';
  notch1.frequency.value = 1100;
  notch1.Q.value = 0.85;
  notch1.gain.value = -18;
  const notch2 = ctx.createBiquadFilter();
  notch2.type = 'peaking';
  notch2.frequency.value = 2650;
  notch2.Q.value = 0.9;
  notch2.gain.value = -16;
  const airTrim = ctx.createBiquadFilter();
  airTrim.type = 'highshelf';
  airTrim.frequency.value = 5200;
  airTrim.gain.value = -8;

  midLowSum.connect(monoBedGain);
  monoBedGain.connect(notch1);
  notch1.connect(notch2);
  notch2.connect(airTrim);
  airTrim.connect(merger, 0, 0);
  airTrim.connect(merger, 0, 1);

  merger.connect(sharedKaraokeWetGain);
  sharedKaraokeWetGain.connect(master);

  return sharedMediaPreBus;
}

export function setKaraokeVocalSuppression(enabled: boolean): void {
  karaokeSuppressionActive = Boolean(enabled);
  if (!sharedCtx || !sharedMediaDryGain || !sharedKaraokeWetGain) return;
  try {
    const now = sharedCtx.currentTime;
    sharedMediaDryGain.gain.setTargetAtTime(enabled ? 0.0 : 1.0, now, 0.035);
    sharedKaraokeWetGain.gain.setTargetAtTime(enabled ? 1.0 : 0.0, now, 0.035);
  } catch {
    sharedMediaDryGain.gain.value = enabled ? 0.0 : 1.0;
    sharedKaraokeWetGain.gain.value = enabled ? 1.0 : 0.0;
  }
}

export function isKaraokeVocalSuppressionActive(): boolean {
  return karaokeSuppressionActive;
}

export function getStudioAnalyser(): AnalyserNode | null {
  if (!sharedCtx) return null;
  getStudioMasterNode(sharedCtx);
  return sharedAnalyser;
}

export function attachMediaElementToAnalyser(el: HTMLMediaElement | null): boolean {
  if (!el) return false;
  if (connectedMediaElements.has(el)) return true;
  if (!isWebAudioSupported()) return false;
  try {
    const ctx = getAudioContext();
    const src = ctx.createMediaElementSource(el);
    src.connect(getMediaPlaybackBus(ctx));
    connectedMediaElements.add(el);
    return true;
  } catch {
    // MediaElementAudioSource already attached or unavailable
    return connectedMediaElements.has(el);
  }
}

export function getMediaPlaybackCaptureStream(): MediaStream | null {
  if (!isWebAudioSupported()) return null;
  try {
    const ctx = getAudioContext();
    const preBus = getMediaPlaybackBus(ctx);
    if (!sharedMediaCaptureDest) {
      sharedMediaCaptureDest = ctx.createMediaStreamDestination();
      preBus.connect(sharedMediaCaptureDest);
    }
    // Ultra-quiet (-100dB) keep-alive clock prevents MediaRecorder stalls during quiet intros or stream buffering
    if (!sharedCaptureKeepAliveOsc) {
      try {
        const osc = ctx.createOscillator();
        const silence = ctx.createGain();
        osc.frequency.value = 18;
        silence.gain.value = 0.00001;
        osc.connect(silence).connect(sharedMediaCaptureDest);
        osc.start();
        sharedCaptureKeepAliveOsc = osc;
      } catch {
        // ignore keep-alive errors
      }
    }
    return sharedMediaCaptureDest.stream;
  } catch {
    return null;
  }
}

export function attachExternalAudioStreamToRecorder(externalStream: MediaStream): () => void {
  if (!isWebAudioSupported()) return () => {};
  try {
    const ctx = getAudioContext();
    getStudioMasterNode(ctx);
    getMediaPlaybackCaptureStream();
    const src = ctx.createMediaStreamSource(externalStream);
    // Feed visualizer analyser + MediaRecorder destination ONLY (not ctx.destination, preventing echo)
    if (sharedAnalyser) {
      src.connect(sharedAnalyser);
    }
    if (sharedMediaCaptureDest) {
      src.connect(sharedMediaCaptureDest);
    }
    return () => {
      try {
        src.disconnect();
      } catch {
        // ignore disconnect errors
      }
    };
  } catch {
    return () => {};
  }
}

export function triggerSynthPad(
  ctx: BaseAudioContext,
  destination: AudioNode,
  padId: DrumPadId,
  when = ctx.currentTime,
  gainAmount = 0.85,
  kitId: GenreKitId = 'afrobeats'
): void {
  const master = ctx.createGain();
  master.gain.setValueAtTime(gainAmount, when);
  master.connect(destination);

  const isClubBounce =
    kitId === 'gengetone' || kitId === 'dancehall' || kitId === 'kapuka' || kitId === 'baile';
  const isDrill = kitId === 'drill' || kitId === 'gqom';
  const isGospel = kitId === 'gospel';
  const isReggae = kitId === 'reggae' || kitId === 'cumbia';
  const isBenga = kitId === 'benga' || kitId === 'mugithi' || kitId === 'ohangla' || kitId === 'highlife';
  const isAmapiano = kitId === 'amapiano' || kitId === 'garage';
  const isUrbantone = kitId === 'urbantone' || kitId === 'chakacha' || kitId === 'kpop';

  switch (padId) {
    case 'kick808': {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isGospel || isReggae ? 'triangle' : 'sine';
      const startHz = isClubBounce ? 168 : isBenga ? 150 : isReggae ? 120 : 145;
      const midHz = isClubBounce ? 52 : isReggae ? 48 : 42;
      const endHz = isDrill ? 30 : isReggae ? 44 : isClubBounce ? 42 : 34;
      const decaySec = isDrill ? 0.56 : isReggae ? 0.34 : isClubBounce ? 0.38 : 0.48;
      osc.frequency.setValueAtTime(startHz, when);
      osc.frequency.exponentialRampToValueAtTime(midHz, when + 0.12);
      osc.frequency.exponentialRampToValueAtTime(endHz, when + decaySec);
      gain.gain.setValueAtTime(1.0, when);
      gain.gain.exponentialRampToValueAtTime(0.001, when + decaySec + 0.03);
      osc.connect(gain).connect(master);
      osc.start(when);
      osc.stop(when + decaySec + 0.05);
      break;
    }
    case 'snare': {
      const noiseBuf = createNoiseBuffer(ctx, 0.24);
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuf;
      const filter = ctx.createBiquadFilter();
      filter.type = isDrill ? 'bandpass' : 'highpass';
      filter.frequency.setValueAtTime(
        isDrill ? 1850 : isClubBounce ? 1250 : isGospel || isReggae ? 680 : 900,
        when
      );
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(isDrill ? 0.8 : 0.7, when);
      nGain.gain.exponentialRampToValueAtTime(0.001, when + (isDrill ? 0.13 : 0.18));
      noise.connect(filter).connect(nGain).connect(master);
      noise.start(when);

      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(isClubBounce ? 255 : isDrill ? 280 : isGospel ? 185 : 210, when);
      osc.frequency.exponentialRampToValueAtTime(isClubBounce ? 130 : 110, when + 0.08);
      const oGain = ctx.createGain();
      oGain.gain.setValueAtTime(0.55, when);
      oGain.gain.exponentialRampToValueAtTime(0.001, when + 0.11);
      osc.connect(oGain).connect(master);
      osc.start(when);
      osc.stop(when + 0.12);
      break;
    }
    case 'clap': {
      const offsets = isGospel ? [0, 0.015, 0.03, 0.044] : [0, 0.012, 0.025];
      offsets.forEach((offset, idx) => {
        const noise = ctx.createBufferSource();
        noise.buffer = createNoiseBuffer(ctx, 0.18);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(isGospel ? 1200 : isClubBounce ? 1550 : 1350, when + offset);
        bp.Q.setValueAtTime(1.3, when + offset);
        const g = ctx.createGain();
        const isLast = idx === offsets.length - 1;
        g.gain.setValueAtTime(isLast ? 0.65 : 0.38, when + offset);
        g.gain.exponentialRampToValueAtTime(0.001, when + offset + (isLast ? 0.17 : 0.04));
        noise.connect(bp).connect(g).connect(master);
        noise.start(when + offset);
      });
      break;
    }
    case 'hihatClosed': {
      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, 0.07);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(isDrill ? 7800 : isReggae ? 5200 : 6500, when);
      const g = ctx.createGain();
      g.gain.setValueAtTime(isDrill ? 0.5 : 0.45, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + (isDrill ? 0.045 : 0.055));
      noise.connect(hp).connect(g).connect(master);
      noise.start(when);
      break;
    }
    case 'hihatOpen': {
      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, isGospel ? 0.5 : 0.35);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(isGospel ? 5200 : 5800, when);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.45, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + (isGospel ? 0.45 : 0.3));
      noise.connect(hp).connect(g).connect(master);
      noise.start(when);
      break;
    }
    case 'logDrum': {
      const osc = ctx.createOscillator();
      osc.type = isAmapiano || isClubBounce || isUrbantone ? 'sine' : 'triangle';
      const topHz = isAmapiano ? 245 : isClubBounce ? 210 : isBenga ? 180 : 220;
      const botHz = isAmapiano ? 64 : isClubBounce ? 72 : 76;
      const dur = isAmapiano ? 0.32 : 0.24;
      osc.frequency.setValueAtTime(topHz, when);
      osc.frequency.exponentialRampToValueAtTime(botHz, when + 0.09);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.95, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + dur);
      osc.connect(g).connect(master);
      osc.start(when);
      osc.stop(when + dur + 0.02);
      break;
    }
    case 'rimshot': {
      const osc = ctx.createOscillator();
      osc.type = isBenga || isReggae ? 'triangle' : 'square';
      const startHz = isBenga ? 720 : isReggae ? 420 : isClubBounce ? 540 : 480;
      const endHz = isBenga ? 520 : isReggae ? 260 : 290;
      osc.frequency.setValueAtTime(startHz, when);
      osc.frequency.exponentialRampToValueAtTime(endHz, when + 0.035);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(isBenga ? 2100 : 1600, when);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.58, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + (isBenga ? 0.08 : 0.045));
      osc.connect(bp).connect(g).connect(master);
      osc.start(when);
      osc.stop(when + 0.09);
      break;
    }
    case 'shaker': {
      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, isGospel ? 0.14 : 0.09);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(isGospel ? 8800 : isBenga ? 6800 : 7500, when);
      bp.Q.setValueAtTime(isGospel ? 2.8 : 2.0, when);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.02, when);
      g.gain.linearRampToValueAtTime(isGospel ? 0.42 : 0.35, when + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, when + (isGospel ? 0.13 : 0.085));
      noise.connect(bp).connect(g).connect(master);
      noise.start(when);
      break;
    }
    case 'subBass': {
      const osc = ctx.createOscillator();
      osc.type = isClubBounce || isDrill ? 'sawtooth' : 'triangle';
      if (isDrill) {
        // Authentic Drill 808 slide
        osc.frequency.setValueAtTime(55, when);
        osc.frequency.exponentialRampToValueAtTime(82.41, when + 0.14);
        osc.frequency.exponentialRampToValueAtTime(49, when + 0.38);
      } else if (isReggae) {
        osc.frequency.setValueAtTime(49, when);
      } else if (isBenga) {
        osc.frequency.setValueAtTime(73.42, when);
      } else {
        osc.frequency.setValueAtTime(55, when);
      }
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(isDrill ? 260 : isClubBounce ? 230 : 180, when);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.9, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + (isDrill ? 0.62 : 0.55));
      osc.connect(lp).connect(g).connect(master);
      osc.start(when);
      osc.stop(when + 0.65);
      break;
    }
    case 'rhodesC':
    case 'rhodesF':
    case 'rhodesG': {
      const chordVoicings: Record<string, Record<'rhodesC' | 'rhodesF' | 'rhodesG', number[]>> = {
        gospel: {
          rhodesC: [261.63, 329.63, 392.0, 493.88, 587.33],
          rhodesF: [174.61, 220.0, 261.63, 329.63, 392.0],
          rhodesG: [196.0, 246.94, 329.63, 349.23, 440.0],
        },
        drill: {
          rhodesC: [130.81, 155.56, 196.0, 233.08],
          rhodesF: [103.83, 130.81, 155.56, 196.0],
          rhodesG: [98.0, 123.47, 146.83, 174.61],
        },
        reggae: {
          rhodesC: [220.0, 261.63, 329.63],
          rhodesF: [146.83, 174.61, 220.0],
          rhodesG: [196.0, 246.94, 293.66],
        },
        gengetone: {
          rhodesC: [220.0, 261.63, 329.63],
          rhodesF: [174.61, 220.0, 261.63],
          rhodesG: [164.81, 207.65, 246.94, 293.66],
        },
        benga: {
          rhodesC: [261.63, 329.63, 392.0],
          rhodesF: [174.61, 220.0, 261.63],
          rhodesG: [196.0, 246.94, 293.66],
        },
        default: {
          rhodesC: [220, 261.63, 329.63, 392.0],
          rhodesF: [174.61, 220, 261.63, 329.63],
          rhodesG: [196.0, 246.94, 293.66, 329.63],
        },
      };
      const family = isGospel
        ? 'gospel'
        : isDrill
        ? 'drill'
        : isReggae
        ? 'reggae'
        : isClubBounce
        ? 'gengetone'
        : isBenga
        ? 'benga'
        : 'default';
      const notes = chordVoicings[family][padId];
      const decay = isReggae ? 0.16 : isClubBounce ? 0.28 : isGospel ? 0.85 : 0.7;
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = isGospel || isClubBounce ? 'triangle' : isReggae ? 'sawtooth' : 'sine';
        const noteStart = isBenga ? when + idx * 0.025 : when;
        osc.frequency.setValueAtTime(freq, noteStart);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(isReggae ? 1800 : isDrill ? 1400 : 2800, noteStart);
        const g = ctx.createGain();
        g.gain.setValueAtTime(isGospel ? 0.18 : 0.22, noteStart);
        g.gain.exponentialRampToValueAtTime(0.001, noteStart + decay);
        osc.connect(lp).connect(g).connect(master);
        osc.start(noteStart);
        osc.stop(noteStart + decay + 0.03);
      });
      break;
    }
    case 'pluck': {
      const osc = ctx.createOscillator();
      osc.type = isBenga || isReggae ? 'triangle' : isDrill || isUrbantone ? 'sine' : 'sawtooth';
      const baseHz = isBenga ? 587.33 : isDrill ? 659.25 : isReggae ? 329.63 : isClubBounce ? 493.88 : 440;
      osc.frequency.setValueAtTime(baseHz, when);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(isBenga ? 3800 : isReggae ? 1900 : 2800, when);
      lp.frequency.exponentialRampToValueAtTime(isReggae ? 650 : 380, when + (isReggae ? 0.1 : 0.18));
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.45, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + (isReggae ? 0.11 : isBenga ? 0.18 : 0.24));
      osc.connect(lp).connect(g).connect(master);
      osc.start(when);
      osc.stop(when + 0.26);
      break;
    }
    case 'brass': {
      const freqs = isGospel ? [130.81, 164.81, 196.0, 261.63] : [110, 164.81, 220];
      freqs.forEach((freq) => {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, when);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(isGospel ? 1850 : 1400, when);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.24, when);
        g.gain.exponentialRampToValueAtTime(0.001, when + (isGospel ? 0.48 : 0.38));
        osc.connect(lp).connect(g).connect(master);
        osc.start(when);
        osc.stop(when + 0.5);
      });
      break;
    }
    case 'airhorn': {
      if (isReggae) {
        // Classic oscillating Dub Siren
        const osc = ctx.createOscillator();
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(680, when);
        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(7.5, when);
        lfoGain.gain.setValueAtTime(190, when);
        lfo.connect(lfoGain).connect(osc.frequency);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.32, when);
        g.gain.exponentialRampToValueAtTime(0.001, when + 0.58);
        osc.connect(g).connect(master);
        lfo.start(when);
        osc.start(when);
        lfo.stop(when + 0.6);
        osc.stop(when + 0.6);
      } else {
        [349.23, 440, 523.25].forEach((freq) => {
          const osc = ctx.createOscillator();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freq, when);
          osc.frequency.linearRampToValueAtTime(freq * 0.96, when + 0.45);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.22, when);
          g.gain.exponentialRampToValueAtTime(0.001, when + 0.5);
          osc.connect(g).connect(master);
          osc.start(when);
          osc.stop(when + 0.52);
        });
      }
      break;
    }
    case 'scratch': {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(620, when);
      osc.frequency.exponentialRampToValueAtTime(140, when + 0.08);
      osc.frequency.exponentialRampToValueAtTime(510, when + 0.16);
      osc.frequency.exponentialRampToValueAtTime(90, when + 0.24);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1100, when);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.55, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.25);
      osc.connect(bp).connect(g).connect(master);
      osc.start(when);
      osc.stop(when + 0.26);
      break;
    }
    case 'nyatiti': {
      // Kenyan 8-string pentatonic lyre pluck with metallic string transient
      [587.33, 880].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, when);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1900, when);
        bp.Q.setValueAtTime(1.1, when);
        const g = ctx.createGain();
        g.gain.setValueAtTime(idx === 0 ? 0.55 : 0.28, when);
        g.gain.exponentialRampToValueAtTime(0.001, when + 0.36);
        osc.connect(bp).connect(g).connect(master);
        osc.start(when);
        osc.stop(when + 0.38);
      });
      break;
    }
    case 'talkingDrum': {
      // West African pitch-bending squeeze drum
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(155, when);
      osc.frequency.exponentialRampToValueAtTime(330, when + 0.08);
      osc.frequency.exponentialRampToValueAtTime(195, when + 0.26);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(950, when);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.82, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.3);
      osc.connect(lp).connect(g).connect(master);
      osc.start(when);
      osc.stop(when + 0.32);
      break;
    }
    case 'djembe': {
      // Resonant open hand slap + skin tone
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(290, when);
      osc.frequency.exponentialRampToValueAtTime(125, when + 0.09);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.85, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.22);
      osc.connect(g).connect(master);
      osc.start(when);
      osc.stop(when + 0.24);

      const slap = ctx.createBufferSource();
      slap.buffer = createNoiseBuffer(ctx, 0.06);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400, when);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.5, when);
      sg.gain.exponentialRampToValueAtTime(0.001, when + 0.055);
      slap.connect(bp).connect(sg).connect(master);
      slap.start(when);
      break;
    }
    case 'marimba': {
      // Warm rosewood marimba / East African kalimba bar
      [440, 1760].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, when);
        const g = ctx.createGain();
        g.gain.setValueAtTime(idx === 0 ? 0.68 : 0.16, when);
        g.gain.exponentialRampToValueAtTime(0.001, when + (idx === 0 ? 0.42 : 0.09));
        osc.connect(g).connect(master);
        osc.start(when);
        osc.stop(when + 0.44);
      });
      break;
    }
    case 'tabla': {
      // South Asian Tabla Dayan harmonic ring + Bayan sweep
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(370, when);
      osc.frequency.exponentialRampToValueAtTime(260, when + 0.07);
      const overtone = ctx.createOscillator();
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(555, when);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.65, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.28);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.24, when);
      og.gain.exponentialRampToValueAtTime(0.001, when + 0.22);
      osc.connect(g).connect(master);
      overtone.connect(og).connect(master);
      osc.start(when);
      overtone.start(when);
      osc.stop(when + 0.3);
      overtone.stop(when + 0.24);
      break;
    }
    case 'darbuka': {
      // MENA Darbuka Doum/Tek goblet crack
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, when);
      osc.frequency.exponentialRampToValueAtTime(98, when + 0.085);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.84, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.19);
      osc.connect(g).connect(master);
      osc.start(when);
      osc.stop(when + 0.21);
      break;
    }
    case 'steelpan': {
      // Caribbean Steelpan bell harmonics
      [523.25, 1046.5, 1567.98].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, when);
        const g = ctx.createGain();
        g.gain.setValueAtTime(idx === 0 ? 0.5 : idx === 1 ? 0.24 : 0.1, when);
        g.gain.exponentialRampToValueAtTime(0.001, when + (0.48 - idx * 0.1));
        osc.connect(g).connect(master);
        osc.start(when);
        osc.stop(when + 0.5);
      });
      break;
    }
    case 'vocalChop': {
      // Formant-filtered melodic vocal chop
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(392.0, when);
      osc.frequency.exponentialRampToValueAtTime(440.0, when + 0.08);
      const f1 = ctx.createBiquadFilter();
      f1.type = 'bandpass';
      f1.frequency.setValueAtTime(820, when);
      f1.Q.setValueAtTime(3.2, when);
      const f2 = ctx.createBiquadFilter();
      f2.type = 'bandpass';
      f2.frequency.setValueAtTime(1350, when);
      f2.Q.setValueAtTime(3.5, when);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.01, when);
      g.gain.linearRampToValueAtTime(0.55, when + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.34);
      osc.connect(f1).connect(g).connect(master);
      osc.connect(f2).connect(g);
      osc.start(when);
      osc.stop(when + 0.36);
      break;
    }
    case 'isukuti': {
      // Western Kenya Isukuti wooden drum: punchy double-head skin transient + warm tone
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, when);
      osc.frequency.exponentialRampToValueAtTime(92, when + 0.09);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1100, when);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.92, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.28);
      osc.connect(lp).connect(g).connect(master);
      osc.start(when);
      osc.stop(when + 0.3);

      const palm = ctx.createBufferSource();
      palm.buffer = createNoiseBuffer(ctx, 0.045);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1550, when);
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0.45, when);
      pg.gain.exponentialRampToValueAtTime(0.001, when + 0.04);
      palm.connect(bp).connect(pg).connect(master);
      palm.start(when);
      break;
    }
    case 'kayamba': {
      // Kenyan coastal woven-reed shaker with double seed burst
      [0, 0.045].forEach((offset, idx) => {
        const noise = ctx.createBufferSource();
        noise.buffer = createNoiseBuffer(ctx, 0.08);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(idx === 0 ? 5400 : 6900, when + offset);
        bp.Q.setValueAtTime(2.4, when + offset);
        const g = ctx.createGain();
        g.gain.setValueAtTime(idx === 0 ? 0.5 : 0.36, when + offset);
        g.gain.exponentialRampToValueAtTime(0.001, when + offset + 0.07);
        noise.connect(bp).connect(g).connect(master);
        noise.start(when + offset);
      });
      break;
    }
    case 'orutu': {
      // Luo 1-string bowed fiddle expressivo glide with nasal wood formant
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(493.88, when);
      osc.frequency.exponentialRampToValueAtTime(587.33, when + 0.08);
      osc.frequency.linearRampToValueAtTime(523.25, when + 0.35);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1450, when);
      bp.Q.setValueAtTime(1.8, when);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.01, when);
      g.gain.linearRampToValueAtTime(0.42, when + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.42);
      osc.connect(bp).connect(g).connect(master);
      osc.start(when);
      osc.stop(when + 0.44);
      break;
    }
    case 'mbira': {
      // Resonant thumb piano metal tine + gourd buzz overtone
      [659.25, 1318.51, 2637.02].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, when);
        const g = ctx.createGain();
        g.gain.setValueAtTime(idx === 0 ? 0.56 : idx === 1 ? 0.22 : 0.09, when);
        g.gain.exponentialRampToValueAtTime(0.001, when + (idx === 0 ? 0.45 : 0.16));
        osc.connect(g).connect(master);
        osc.start(when);
        osc.stop(when + 0.47);
      });
      break;
    }
    case 'udu': {
      // Igbo clay water-pot liquid resonant upward/downward pitch drop
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(105, when);
      osc.frequency.exponentialRampToValueAtTime(175, when + 0.055);
      osc.frequency.exponentialRampToValueAtTime(78, when + 0.26);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.9, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.28);
      osc.connect(g).connect(master);
      osc.start(when);
      osc.stop(when + 0.3);
      break;
    }
    case 'kora': {
      // West African 21-string harp arpeggiated bright double pluck
      [392.0, 587.33, 783.99].forEach((freq, idx) => {
        const t = when + idx * 0.022;
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(3400, t);
        lp.frequency.exponentialRampToValueAtTime(900, t + 0.32);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.38 - idx * 0.06, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
        osc.connect(lp).connect(g).connect(master);
        osc.start(t);
        osc.stop(t + 0.44);
      });
      break;
    }
    case 'sitar': {
      // South Asian jawari bridge rich metallic twang + pitch bend
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(293.66, when);
      osc.frequency.exponentialRampToValueAtTime(329.63, when + 0.09);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1850, when);
      bp.frequency.exponentialRampToValueAtTime(950, when + 0.45);
      bp.Q.setValueAtTime(2.6, when);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.46, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.48);
      osc.connect(bp).connect(g).connect(master);
      osc.start(when);
      osc.stop(when + 0.5);
      break;
    }
    case 'taiko': {
      // Deep Japanese festival Taiko chest thump + bachi wood click
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(125, when);
      osc.frequency.exponentialRampToValueAtTime(42, when + 0.24);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.98, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.55);
      osc.connect(g).connect(master);
      osc.start(when);
      osc.stop(when + 0.58);

      const crack = ctx.createBufferSource();
      crack.buffer = createNoiseBuffer(ctx, 0.035);
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(1100, when);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.45, when);
      cg.gain.exponentialRampToValueAtTime(0.001, when + 0.03);
      crack.connect(hp).connect(cg).connect(master);
      crack.start(when);
      break;
    }
  }
}

export function createNoiseBuffer(ctx: BaseAudioContext, durationSec: number): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

export interface AdsrEnvelope {
  attack: number;
  decay: number;
  sustain: number;
  release: number;
}

export function triggerBufferPad(
  ctx: BaseAudioContext,
  destination: AudioNode,
  buffer: AudioBuffer,
  when = ctx.currentTime,
  gainAmount = 0.88,
  maxDurationSec = 2.4,
  adsr?: AdsrEnvelope
): void {
  // 1. Professional Studio Master EQ Chain for Assigned Sample Pads & Instrumentals
  const hpFilter = ctx.createBiquadFilter();
  hpFilter.type = 'highpass';
  hpFilter.frequency.setValueAtTime(35, when);
  hpFilter.Q.setValueAtTime(0.707, when);

  const lowShelf = ctx.createBiquadFilter();
  lowShelf.type = 'lowshelf';
  lowShelf.frequency.setValueAtTime(120, when);
  lowShelf.gain.setValueAtTime(3.5, when); // Warmth & low-end body

  const midPresence = ctx.createBiquadFilter();
  midPresence.type = 'peaking';
  midPresence.frequency.setValueAtTime(2400, when);
  midPresence.Q.setValueAtTime(1.0, when);
  midPresence.gain.setValueAtTime(2.8, when); // Instrumental clarity & bite

  const highShelf = ctx.createBiquadFilter();
  highShelf.type = 'highshelf';
  highShelf.frequency.setValueAtTime(8000, when);
  highShelf.gain.setValueAtTime(2.0, when); // Air & sparkle

  const gain = ctx.createGain();
  const playDur = Math.min(buffer.duration, maxDurationSec);
  
  // ADSR Envelope Shaping
  const atk = adsr?.attack ?? 0.008;
  const dec = adsr?.decay ?? 0.15;
  const sus = adsr?.sustain ?? 0.7;
  const rel = adsr?.release ?? 0.25;

  gain.gain.setValueAtTime(0.001, when);
  const peakTime = when + Math.min(playDur * 0.3, Math.max(0.002, atk));
  gain.gain.linearRampToValueAtTime(gainAmount, peakTime);

  const decayEndTime = peakTime + Math.min(playDur * 0.4, Math.max(0.01, dec));
  const sustainLevel = Math.max(0.001, gainAmount * sus);
  gain.gain.exponentialRampToValueAtTime(sustainLevel, decayEndTime);

  const releaseStartTime = Math.max(decayEndTime, when + playDur - Math.max(0.02, rel));
  gain.gain.setValueAtTime(sustainLevel, releaseStartTime);
  gain.gain.exponentialRampToValueAtTime(0.001, when + playDur);

  // Connect Audio Graph: Source -> HP -> LowShelf -> MidPresence -> HighShelf -> Gain -> Destination
  const src = ctx.createBufferSource();
  src.buffer = buffer;

  src.connect(hpFilter);
  hpFilter.connect(lowShelf);
  lowShelf.connect(midPresence);
  midPresence.connect(highShelf);
  highShelf.connect(gain);
  gain.connect(destination);

  src.start(when, 0, playDur);

  // 2. Harmonic Melody & Chord Counterpoint Layer (adds rich melodic backing to instrumentals & pads)
  try {
    const chordFreqs = [261.63, 329.63, 392.0]; // Cmaj7 harmonious voicing
    chordFreqs.forEach((freq, idx) => {
      if (ctx instanceof AudioContext && ctx.state === 'running') {
        const osc = ctx.createOscillator();
        const chordGain = ctx.createGain();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, when + idx * 0.02);
        
        chordGain.gain.setValueAtTime(0.001, when + idx * 0.02);
        chordGain.gain.linearRampToValueAtTime(0.06, when + idx * 0.02 + 0.04);
        chordGain.gain.exponentialRampToValueAtTime(0.001, when + Math.min(playDur, 1.2));

        osc.connect(chordGain).connect(destination);
        osc.start(when + idx * 0.02);
        osc.stop(when + Math.min(playDur, 1.2));
      }
    });
  } catch {
    // ignore secondary harmony errors if offline context
  }
}

// Render 16-step beat pattern into an AudioBuffer for WAV export or DAW import
export async function renderPatternToBuffer(
  pattern: Record<string, boolean[]>,
  bpm: number,
  bars = 2,
  customPadBuffers?: Partial<Record<DrumPadId, AudioBuffer>>,
  kitId: GenreKitId = 'afrobeats'
): Promise<AudioBuffer> {
  const stepSec = 60 / bpm / 4;
  const totalSteps = 16 * bars;
  const durationSec = totalSteps * stepSec + 0.5;
  const sampleRate = 44100;
  const offline = new OfflineAudioContext(2, Math.ceil(durationSec * sampleRate), sampleRate);

  for (let step = 0; step < totalSteps; step++) {
    const stepIdx = step % 16;
    const time = step * stepSec;
    for (const [padId, steps] of Object.entries(pattern)) {
      if (steps[stepIdx]) {
        const customBuf = customPadBuffers?.[padId as DrumPadId];
        if (customBuf) {
          triggerBufferPad(offline, offline.destination, customBuf, time, 0.78, 1.8);
        } else {
          triggerSynthPad(offline, offline.destination, padId as DrumPadId, time, 0.78, kitId);
        }
      }
    }
  }
  return offline.startRendering();
}

function seededPatternUnit(seed: number): number {
  const x = Math.sin(seed * 19.371 + 41.19) * 43758.5453;
  return x - Math.floor(x);
}

export function triggerFineDrumStep(
  ctx: BaseAudioContext,
  destination: AudioNode,
  padId: DrumPadId,
  baseWhenSec: number,
  stepSec: number,
  detail?: BeatStepDetail,
  customBuf?: AudioBuffer,
  kitId: GenreKitId = 'afrobeats',
  seed = 1
): void {
  const prob = detail?.probability ?? 1;
  if (prob < 1 && seededPatternUnit(seed) > prob) {
    return;
  }

  const microOffsetSec = ((detail?.microShiftPct ?? 0) / 100) * stepSec;
  const hitTime = Math.max(ctx.currentTime > 0 ? ctx.currentTime : 0.001, baseWhenSec + microOffsetSec);
  const velocity = Math.max(0.15, Math.min(1.0, detail?.velocity ?? 0.82));
  const ratchet = Math.max(1, Math.min(4, detail?.ratchet ?? 1));

  // Optional grace-note flam slightly before primary strike
  if (detail?.flam) {
    const flamTime = Math.max(0.001, hitTime - Math.min(0.022, stepSec * 0.16));
    const flamGain = velocity * 0.42;
    if (customBuf) {
      triggerBufferPad(ctx, destination, customBuf, flamTime, flamGain, 0.4);
    } else {
      triggerSynthPad(ctx, destination, padId, flamTime, flamGain, kitId);
    }
  }

  const subStep = stepSec / ratchet;
  for (let r = 0; r < ratchet; r++) {
    const t = hitTime + r * subStep;
    const rollScale = ratchet > 1 ? 0.58 + (0.42 * (r + 1)) / ratchet : 1.0;
    const g = velocity * 0.85 * rollScale;
    if (customBuf) {
      triggerBufferPad(ctx, destination, customBuf, t, g, ratchet > 1 ? Math.max(0.08, subStep * 1.1) : 1.8);
    } else {
      triggerSynthPad(ctx, destination, padId, t, g, kitId);
    }
  }
}

export interface FinePatternRenderOptions {
  swingPct?: number;
  stepDetails?: Record<string, BeatStepDetail[]>;
  mutedLanes?: Record<string, boolean>;
  soloLane?: string | null;
  seed?: number;
}

// Render 16/32-step fine beat pattern with swing, velocity dynamics, ratchets, flam, micro-timing & probability
export async function renderFinePatternToBuffer(
  pattern: Record<string, boolean[]>,
  bpm: number,
  bars = 2,
  customPadBuffers?: Partial<Record<DrumPadId, AudioBuffer>>,
  kitId: GenreKitId = 'afrobeats',
  options?: FinePatternRenderOptions
): Promise<AudioBuffer> {
  const stepSec = 60 / Math.max(40, Math.min(240, bpm)) / 4;
  const swingPct = Math.max(0, Math.min(50, options?.swingPct ?? 0));
  const totalSteps = 16 * Math.max(1, bars);
  const durationSec = totalSteps * stepSec + 0.65;
  const sampleRate = 44100;
  const offline = new OfflineAudioContext(2, Math.ceil(durationSec * sampleRate), sampleRate);

  const bus = offline.createGain();
  bus.gain.value = 0.88;
  bus.connect(offline.destination);

  const entries = Object.entries(pattern);
  for (let step = 0; step < totalSteps; step++) {
    const swingOffset = step % 2 === 1 ? (swingPct / 100) * (stepSec * 0.65) : 0;
    const baseTime = Math.max(0.001, step * stepSec + swingOffset);

    entries.forEach(([padId, steps], laneIdx) => {
      if (options?.soloLane && options.soloLane !== padId) return;
      if (options?.mutedLanes?.[padId]) return;
      const rowLen = Math.max(1, steps.length);
      const stepIdx = step % rowLen;
      if (!steps[stepIdx]) return;

      const detail = options?.stepDetails?.[padId]?.[stepIdx];
      const customBuf = customPadBuffers?.[padId as DrumPadId];
      triggerFineDrumStep(
        offline,
        bus,
        padId as DrumPadId,
        baseTime,
        stepSec,
        detail,
        customBuf,
        kitId,
        (options?.seed ?? 901) + step * 37 + laneIdx * 101
      );
    });
  }

  return offline.startRendering();
}

// Trigger any Beat Pad sound (custom sample or built-in synth) pitched accurately to a MIDI note
export function triggerPitchedBeatPad(
  ctx: BaseAudioContext,
  destination: AudioNode,
  padId: DrumPadId,
  midiPitch: number,
  when = ctx.currentTime,
  durSec = 0.3,
  gainAmount = 0.82,
  customBuf?: AudioBuffer,
  kitId: GenreKitId = 'afrobeats',
  adsr?: AdsrEnvelope
): void {
  const safeWhen = Math.max(ctx.currentTime > 0 ? ctx.currentTime : 0.001, when);
  const safeDur = Math.max(0.06, durSec);
  const safeGain = Math.max(0.05, Math.min(1.0, gainAmount));
  const freq = 440 * Math.pow(2, (midiPitch - 69) / 12);
  const pitchRatio = Math.pow(2, (midiPitch - 60) / 12);

  if (customBuf) {
    const src = ctx.createBufferSource();
    src.buffer = customBuf;
    src.playbackRate.setValueAtTime(Math.max(0.25, Math.min(4.0, pitchRatio)), safeWhen);

    const g = ctx.createGain();
    const atk = adsr?.attack ?? 0.008;
    const rel = adsr?.release ?? 0.14;
    const playDur = Math.min(customBuf.duration / Math.max(0.25, pitchRatio), safeDur + rel);
    g.gain.setValueAtTime(0.001, safeWhen);
    g.gain.linearRampToValueAtTime(safeGain, safeWhen + Math.min(playDur * 0.3, Math.max(0.004, atk)));
    g.gain.setValueAtTime(safeGain, Math.max(safeWhen + 0.01, safeWhen + playDur - Math.max(0.02, rel)));
    g.gain.exponentialRampToValueAtTime(0.001, safeWhen + playDur);

    src.connect(g).connect(destination);
    src.start(safeWhen, 0, playDur);
    return;
  }

  const bus = ctx.createGain();
  bus.gain.setValueAtTime(safeGain, safeWhen);
  bus.connect(destination);

  switch (padId) {
    case 'kick808':
    case 'subBass': {
      const osc = ctx.createOscillator();
      osc.type = padId === 'subBass' && kitId === 'drill' ? 'sawtooth' : 'sine';
      const noteFreq = Math.max(28, freq > 160 ? freq * 0.5 : freq);
      osc.frequency.setValueAtTime(padId === 'kick808' ? noteFreq * 2.2 : noteFreq * 1.15, safeWhen);
      osc.frequency.exponentialRampToValueAtTime(noteFreq, safeWhen + 0.045);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(padId === 'subBass' ? 280 : 420, safeWhen);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, safeWhen);
      g.gain.linearRampToValueAtTime(0.95, safeWhen + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, safeWhen + safeDur + 0.16);

      osc.connect(lp).connect(g).connect(bus);
      osc.start(safeWhen);
      osc.stop(safeWhen + safeDur + 0.18);
      break;
    }
    case 'logDrum': {
      const osc = ctx.createOscillator();
      osc.type = kitId === 'amapiano' ? 'sine' : 'triangle';
      const targetFreq = Math.max(42, freq > 350 ? freq * 0.5 : freq);
      osc.frequency.setValueAtTime(targetFreq * 2.4, safeWhen);
      osc.frequency.exponentialRampToValueAtTime(targetFreq, safeWhen + 0.06);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, safeWhen);
      g.gain.linearRampToValueAtTime(0.92, safeWhen + 0.005);
      g.gain.exponentialRampToValueAtTime(0.001, safeWhen + Math.min(0.42, safeDur + 0.12));

      osc.connect(g).connect(bus);
      osc.start(safeWhen);
      osc.stop(safeWhen + Math.min(0.45, safeDur + 0.14));
      break;
    }
    case 'rhodesC':
    case 'rhodesF':
    case 'rhodesG': {
      const intervals = padId === 'rhodesC' ? [1, 1.1892, 1.4983, 1.7818] : [1, 1.2599, 1.4983, 1.8877];
      intervals.forEach((ratio, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq * ratio, safeWhen + idx * 0.012);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(2600, safeWhen);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, safeWhen + idx * 0.012);
        g.gain.linearRampToValueAtTime(0.24, safeWhen + idx * 0.012 + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, safeWhen + safeDur + 0.28);
        osc.connect(lp).connect(g).connect(bus);
        osc.start(safeWhen + idx * 0.012);
        osc.stop(safeWhen + safeDur + 0.3);
      });
      break;
    }
    case 'pluck':
    case 'nyatiti':
    case 'kora': {
      const ratios = padId === 'kora' ? [1, 1.4983, 2] : padId === 'nyatiti' ? [1, 1.4983] : [1];
      ratios.forEach((ratio, idx) => {
        const t = safeWhen + idx * 0.016;
        const osc = ctx.createOscillator();
        osc.type = padId === 'pluck' ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(freq * ratio, t);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(3600, t);
        lp.frequency.exponentialRampToValueAtTime(750, t + Math.min(0.28, safeDur));
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.42 - idx * 0.1, t + 0.006);
        g.gain.exponentialRampToValueAtTime(0.001, t + safeDur + 0.16);
        osc.connect(lp).connect(g).connect(bus);
        osc.start(t);
        osc.stop(t + safeDur + 0.18);
      });
      break;
    }
    case 'marimba':
    case 'mbira':
    case 'steelpan': {
      const overtoneRatio = padId === 'steelpan' ? 2 : 4;
      [1, overtoneRatio].forEach((ratio, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq * ratio, safeWhen);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, safeWhen);
        g.gain.linearRampToValueAtTime(idx === 0 ? 0.62 : 0.18, safeWhen + 0.005);
        g.gain.exponentialRampToValueAtTime(0.001, safeWhen + (idx === 0 ? safeDur + 0.18 : 0.11));
        osc.connect(g).connect(bus);
        osc.start(safeWhen);
        osc.stop(safeWhen + safeDur + 0.22);
      });
      break;
    }
    case 'brass':
    case 'orutu':
    case 'sitar':
    case 'vocalChop': {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc2.type = 'sawtooth';
      if (padId === 'orutu' || padId === 'sitar') {
        osc1.frequency.setValueAtTime(freq * 0.94, safeWhen);
        osc1.frequency.exponentialRampToValueAtTime(freq, safeWhen + 0.065);
        osc2.frequency.setValueAtTime(freq * 0.94, safeWhen);
        osc2.frequency.exponentialRampToValueAtTime(freq * 1.004, safeWhen + 0.065);
      } else {
        osc1.frequency.setValueAtTime(freq, safeWhen);
        osc2.frequency.setValueAtTime(freq * 1.005, safeWhen);
      }

      const filter = ctx.createBiquadFilter();
      filter.type = padId === 'vocalChop' || padId === 'sitar' ? 'bandpass' : 'lowpass';
      filter.frequency.setValueAtTime(
        padId === 'vocalChop' ? Math.max(550, Math.min(2200, freq * 2.2)) : 2600,
        safeWhen
      );
      if (filter.type === 'bandpass') {
        filter.Q.setValueAtTime(2.4, safeWhen);
      } else {
        filter.frequency.exponentialRampToValueAtTime(900, safeWhen + safeDur);
      }

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, safeWhen);
      g.gain.linearRampToValueAtTime(0.32, safeWhen + 0.018);
      g.gain.exponentialRampToValueAtTime(0.001, safeWhen + safeDur + 0.14);

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(g).connect(bus);
      osc1.start(safeWhen);
      osc2.start(safeWhen);
      osc1.stop(safeWhen + safeDur + 0.16);
      osc2.stop(safeWhen + safeDur + 0.16);
      break;
    }
    case 'talkingDrum':
    case 'djembe':
    case 'udu':
    case 'tabla':
    case 'darbuka':
    case 'isukuti':
    case 'taiko': {
      const osc = ctx.createOscillator();
      osc.type = padId === 'talkingDrum' || padId === 'isukuti' ? 'triangle' : 'sine';
      const drumFreq = Math.max(48, Math.min(520, freq * 0.75));
      if (padId === 'talkingDrum') {
        osc.frequency.setValueAtTime(drumFreq * 0.78, safeWhen);
        osc.frequency.exponentialRampToValueAtTime(drumFreq * 1.35, safeWhen + 0.07);
        osc.frequency.exponentialRampToValueAtTime(drumFreq, safeWhen + Math.min(0.24, safeDur));
      } else {
        osc.frequency.setValueAtTime(drumFreq * 1.85, safeWhen);
        osc.frequency.exponentialRampToValueAtTime(drumFreq, safeWhen + 0.075);
      }
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, safeWhen);
      g.gain.linearRampToValueAtTime(0.78, safeWhen + 0.006);
      g.gain.exponentialRampToValueAtTime(0.001, safeWhen + safeDur + 0.1);
      osc.connect(g).connect(bus);
      osc.start(safeWhen);
      osc.stop(safeWhen + safeDur + 0.12);
      break;
    }
    default: {
      // Snare, clap, hats, shaker, rimshot, airhorn, scratch — tuned body + filtered noise
      const tone = ctx.createOscillator();
      tone.type = 'triangle';
      tone.frequency.setValueAtTime(Math.max(110, freq), safeWhen);
      tone.frequency.exponentialRampToValueAtTime(Math.max(70, freq * 0.65), safeWhen + 0.08);

      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.38, safeWhen);
      tg.gain.exponentialRampToValueAtTime(0.001, safeWhen + Math.min(0.18, safeDur));
      tone.connect(tg).connect(bus);
      tone.start(safeWhen);
      tone.stop(safeWhen + 0.2);

      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, 0.12);
      const bp = ctx.createBiquadFilter();
      bp.type = padId === 'hihatClosed' || padId === 'hihatOpen' || padId === 'shaker' ? 'highpass' : 'bandpass';
      bp.frequency.setValueAtTime(Math.max(900, Math.min(9000, freq * 4.5)), safeWhen);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.32, safeWhen);
      ng.gain.exponentialRampToValueAtTime(0.001, safeWhen + Math.min(0.11, safeDur));
      noise.connect(bp).connect(ng).connect(bus);
      noise.start(safeWhen);
      break;
    }
  }
}

export async function renderPadMelodyPatternToBuffer(
  notes: PadMelodyNote[],
  bpm: number,
  totalSteps = 32,
  customPadBuffers?: Partial<Record<DrumPadId, AudioBuffer>>,
  kitId: GenreKitId = 'afrobeats',
  padAdsrs?: Record<string, AdsrEnvelope>,
  swingPct = 0
): Promise<AudioBuffer> {
  const stepSec = 60 / Math.max(40, Math.min(240, bpm)) / 4;
  const clampedSwing = Math.max(0, Math.min(45, swingPct));
  const durationSec = Math.max(1.0, totalSteps * stepSec + 0.75);
  const sampleRate = 44100;
  const offline = new OfflineAudioContext(2, Math.ceil(durationSec * sampleRate), sampleRate);

  const master = offline.createGain();
  master.gain.value = 0.85;
  master.connect(offline.destination);

  notes.forEach((note) => {
    if (note.startStep >= totalSteps) return;
    const swingOffset = note.startStep % 2 === 1 ? (clampedSwing / 100) * (stepSec * 0.65) : 0;
    const when = Math.max(0.001, note.startStep * stepSec + swingOffset);
    const durSec = Math.max(0.06, note.durationSteps * stepSec);
    const padId = note.padId as DrumPadId;
    triggerPitchedBeatPad(
      offline,
      master,
      padId,
      note.pitch,
      when,
      durSec,
      note.velocity,
      customPadBuffers?.[padId],
      kitId,
      padAdsrs?.[padId]
    );
  });

  return offline.startRendering();
}

// Generate a synthetic full groove AudioBuffer for Virtual DJ / Discover / DAW / Global Instrumental Packs
export async function renderGrooveBuffer(
  style: GlobalGrooveStyle,
  bpm: number,
  bars = 4
): Promise<AudioBuffer> {
  const patterns: Record<GlobalGrooveStyle, { kit: GenreKitId; pat: Record<string, boolean[]> }> = {
    afro: {
      kit: 'afrobeats',
      pat: {
        kick808: [true, false, false, false, false, false, true, false, false, false, true, false, false, false, false, false],
        logDrum: [false, false, false, true, false, false, false, false, false, false, false, true, false, true, false, false],
        rimshot: [false, false, true, false, false, true, false, false, false, false, true, false, false, true, false, false],
        shaker: [true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true],
        talkingDrum: [false, false, false, false, false, false, true, false, false, false, false, false, true, false, true, false],
        rhodesC: [true, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false],
        rhodesF: [false, false, false, false, false, false, false, false, true, false, false, false, false, false, false, false],
      },
    },
    gengetone: {
      kit: 'gengetone',
      pat: {
        kick808: [true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false],
        snare: [false, false, false, true, false, false, true, false, false, false, false, true, false, false, true, false],
        rimshot: [false, false, false, false, false, false, true, false, false, false, false, false, false, false, true, true],
        logDrum: [false, false, true, false, false, false, false, true, false, false, true, false, false, false, false, false],
        hihatClosed: [true, false, true, false, true, false, true, false, true, false, true, false, true, false, true, false],
        subBass: [true, false, false, false, false, false, true, false, true, false, false, false, false, false, true, false],
        pluck: [true, false, false, true, false, false, false, false, true, false, false, true, false, false, false, false],
      },
    },
    urbantone: {
      kit: 'urbantone',
      pat: {
        kick808: [true, false, false, false, false, false, true, false, false, false, true, false, false, false, false, false],
        clap: [false, false, false, false, true, false, false, false, false, false, false, false, true, false, false, false],
        rimshot: [false, false, true, false, false, true, false, false, false, false, true, false, false, true, false, false],
        marimba: [false, false, true, false, false, false, true, false, false, true, false, false, true, false, false, false],
        shaker: [true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true],
        rhodesC: [true, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false],
      },
    },
    benga: {
      kit: 'benga',
      pat: {
        kick808: [true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false],
        nyatiti: [true, false, true, false, false, true, false, true, true, false, true, false, false, true, false, true],
        rimshot: [false, false, true, false, false, false, true, false, false, false, true, false, false, false, true, false],
        shaker: [true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true],
        subBass: [true, false, false, true, false, false, true, false, false, true, false, false, true, false, false, false],
      },
    },
    amapiano: {
      kit: 'amapiano',
      pat: {
        kick808: [true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false],
        logDrum: [false, false, false, true, false, false, true, false, false, true, false, false, true, false, true, false],
        shaker: [true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true],
        rhodesC: [true, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false],
        rhodesF: [false, false, false, false, false, false, false, false, true, false, false, false, false, false, false, false],
      },
    },
    drill: {
      kit: 'drill',
      pat: {
        kick808: [true, false, false, false, false, false, false, false, false, false, true, false, false, true, false, false],
        snare: [false, false, false, false, false, false, false, false, true, false, false, false, false, false, true, false],
        hihatClosed: [true, false, true, false, true, true, false, true, true, false, true, false, true, true, true, false],
        subBass: [true, false, false, false, false, false, false, true, false, false, true, false, false, true, false, true],
        rhodesC: [true, false, false, false, false, false, false, false, true, false, false, false, false, false, false, false],
      },
    },
    gospel: {
      kit: 'gospel',
      pat: {
        kick808: [true, false, false, false, false, false, true, false, true, false, false, false, false, false, false, false],
        snare: [false, false, false, false, true, false, false, false, false, false, false, false, true, false, false, false],
        hihatOpen: [false, false, true, false, false, false, true, false, false, false, true, false, false, false, true, false],
        brass: [true, false, false, false, false, false, false, false, true, false, false, false, false, false, false, false],
        rhodesC: [true, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false],
        rhodesG: [false, false, false, false, false, false, false, false, true, false, false, false, false, false, false, false],
      },
    },
    reggae: {
      kit: 'reggae',
      pat: {
        kick808: [false, false, false, false, false, false, false, false, true, false, false, false, false, false, false, false],
        rimshot: [false, false, false, false, false, false, false, false, true, false, false, false, false, false, false, false],
        rhodesC: [false, false, true, false, false, false, true, false, false, false, true, false, false, false, true, false],
        subBass: [true, false, false, true, false, false, false, false, true, false, false, true, false, false, false, false],
        hihatClosed: [true, false, true, false, true, false, true, false, true, false, true, false, true, false, true, false],
      },
    },
    dancehall: {
      kit: 'dancehall',
      pat: {
        kick808: [true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false],
        snare: [false, false, false, true, false, false, true, false, false, false, false, true, false, false, true, false],
        steelpan: [true, false, false, true, false, false, true, false, false, false, true, false, false, true, false, false],
        subBass: [true, false, false, false, false, false, true, false, true, false, false, false, false, false, true, false],
        hihatClosed: [true, false, true, false, true, false, true, false, true, false, true, false, true, false, true, false],
      },
    },
    bongo: {
      kit: 'bongo_flava',
      pat: {
        kick808: [true, false, false, false, false, false, true, false, false, false, true, false, false, false, false, false],
        snare: [false, false, false, true, false, false, false, false, false, false, false, true, false, false, false, false],
        marimba: [true, false, false, true, false, false, true, false, false, true, false, false, true, false, false, false],
        djembe: [false, false, true, false, false, true, false, false, false, false, true, false, false, true, false, false],
        shaker: [true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true],
        rhodesF: [true, false, false, false, false, false, false, false, true, false, false, false, false, false, false, false],
      },
    },
    soukous: {
      kit: 'soukous',
      pat: {
        kick808: [true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false],
        nyatiti: [true, false, true, true, false, true, false, true, true, false, true, true, false, true, false, true],
        djembe: [false, false, true, false, false, false, true, false, false, false, true, false, false, false, true, false],
        shaker: [true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true],
        subBass: [true, false, false, true, false, false, true, false, false, true, false, false, true, false, false, false],
      },
    },
    reggaeton: {
      kit: 'reggaeton',
      pat: {
        kick808: [true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false],
        snare: [false, false, false, true, false, false, true, false, false, false, false, true, false, false, true, false],
        rimshot: [false, false, false, false, false, false, true, false, false, false, false, false, false, false, true, false],
        steelpan: [true, false, false, false, false, false, true, false, false, false, true, false, false, false, false, false],
        subBass: [true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false],
      },
    },
    boombap: {
      kit: 'boombap',
      pat: {
        kick808: [true, false, false, true, false, false, false, false, false, false, true, true, false, false, false, false],
        snare: [false, false, false, false, true, false, false, false, false, false, false, false, true, false, false, false],
        hihatClosed: [true, false, true, false, true, false, true, false, true, false, true, false, true, false, true, false],
        rhodesC: [true, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false],
        rhodesF: [false, false, false, false, false, false, false, false, true, false, false, false, false, false, false, false],
        vocalChop: [true, false, false, false, false, false, true, false, false, false, false, false, false, false, false, false],
      },
    },
    arabic: {
      kit: 'arabic_oriental',
      pat: {
        kick808: [true, false, false, false, false, false, true, false, true, false, false, false, false, false, false, false],
        darbuka: [true, false, true, true, false, false, true, false, true, false, true, false, false, true, false, true],
        clap: [false, false, false, false, true, false, false, false, false, false, false, false, true, false, false, false],
        nyatiti: [true, false, false, true, false, false, true, false, true, false, false, true, false, false, true, false],
        subBass: [true, false, false, false, false, false, true, false, true, false, false, false, false, false, false, false],
      },
    },
    desi: {
      kit: 'desi_tabla',
      pat: {
        kick808: [true, false, false, false, false, false, true, false, false, false, true, false, false, false, false, false],
        tabla: [true, false, true, false, true, true, false, true, true, false, true, false, true, true, false, true],
        clap: [false, false, false, false, true, false, false, false, false, false, false, false, true, false, false, false],
        vocalChop: [true, false, false, false, false, false, false, false, true, false, false, false, false, false, false, false],
        subBass: [true, false, false, false, false, false, true, false, false, false, true, false, false, false, false, false],
      },
    },
    house: {
      kit: 'house',
      pat: {
        kick808: [true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false],
        clap: [false, false, false, false, true, false, false, false, false, false, false, false, true, false, false, false],
        hihatOpen: [false, false, true, false, false, false, true, false, false, false, true, false, false, false, true, false],
        subBass: [true, false, false, true, false, false, true, false, true, false, false, true, false, false, true, false],
        rhodesG: [true, false, false, false, false, false, true, false, false, false, false, false, false, false, false, false],
      },
    },
    trap: {
      kit: 'trap',
      pat: {
        kick808: [true, false, false, false, false, false, false, true, false, false, true, false, false, false, false, false],
        snare: [false, false, false, false, false, false, false, false, true, false, false, false, false, false, false, false],
        hihatClosed: [true, true, true, true, true, false, true, true, true, true, true, true, true, true, true, false],
        subBass: [true, false, false, false, false, false, false, true, false, false, true, false, false, false, false, false],
        pluck: [true, false, false, true, false, false, true, false, false, false, true, false, true, false, false, false],
      },
    },
    lofi: {
      kit: 'lofi',
      pat: {
        kick808: [true, false, false, false, false, false, false, true, false, false, true, false, false, false, false, false],
        snare: [false, false, false, false, true, false, false, false, false, false, false, false, true, false, false, false],
        shaker: [true, false, true, false, true, false, true, false, true, false, true, false, true, false, true, false],
        rhodesF: [true, false, false, false, false, false, false, false, true, false, false, false, false, false, false, false],
        marimba: [false, false, true, false, false, false, false, false, false, false, true, false, false, false, false, false],
      },
    },
    kapuka: {
      kit: 'kapuka',
      pat: {
        kick808: [true, false, false, true, false, false, true, false, true, false, false, true, false, false, false, false],
        clap: [false, false, false, false, true, false, false, false, false, false, false, false, true, false, false, false],
        rimshot: [false, false, true, false, false, false, false, true, false, false, true, false, false, false, true, false],
        shaker: [true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true],
        subBass: [true, false, false, false, false, false, true, false, true, false, false, false, false, false, false, false],
        brass: [true, false, false, false, false, false, false, false, false, false, true, false, false, false, false, false],
      },
    },
    mugithi: {
      kit: 'mugithi',
      pat: {
        kick808: [true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false],
        snare: [false, false, true, false, false, false, true, false, false, false, true, false, false, false, true, false],
        nyatiti: [true, false, true, true, false, true, false, true, true, false, true, true, false, true, false, true],
        orutu: [true, false, false, false, false, false, true, false, false, false, false, false, true, false, false, false],
        kayamba: [true, true, false, true, true, true, false, true, true, true, false, true, true, true, false, true],
      },
    },
    ohangla: {
      kit: 'ohangla',
      pat: {
        isukuti: [true, false, true, false, true, false, false, true, true, false, true, false, true, false, true, false],
        kick808: [true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false],
        orutu: [true, false, false, true, false, false, true, false, true, false, false, true, false, false, true, false],
        kayamba: [true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true],
        nyatiti: [false, false, true, false, false, true, false, false, false, false, true, false, false, true, false, false],
      },
    },
    chakacha: {
      kit: 'chakacha',
      pat: {
        kick808: [true, false, false, false, false, false, true, false, true, false, false, false, false, false, true, false],
        kayamba: [true, true, false, true, true, false, true, true, true, true, false, true, true, false, true, true],
        djembe: [false, false, true, false, true, false, false, true, false, false, true, false, true, false, false, true],
        udu: [true, false, false, true, false, false, false, false, true, false, false, true, false, false, false, false],
        marimba: [true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false],
      },
    },
    highlife: {
      kit: 'highlife',
      pat: {
        kick808: [true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false],
        talkingDrum: [false, false, false, true, false, false, true, false, false, false, true, false, false, true, false, false],
        kora: [true, false, true, false, false, true, false, true, true, false, true, false, false, true, false, true],
        rimshot: [true, false, false, true, false, false, true, false, false, false, true, false, true, false, false, false],
        brass: [true, false, false, false, false, false, false, false, false, false, true, false, false, false, false, false],
      },
    },
    gqom: {
      kit: 'gqom',
      pat: {
        kick808: [true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false],
        logDrum: [false, false, false, true, false, false, true, false, false, false, false, true, false, true, false, false],
        rimshot: [false, false, true, false, false, true, false, false, false, false, true, false, false, true, false, false],
        shaker: [false, true, false, true, false, true, false, true, false, true, false, true, false, true, false, true],
        subBass: [true, false, false, false, false, false, false, false, true, false, false, true, false, false, false, false],
      },
    },
    baile: {
      kit: 'baile',
      pat: {
        kick808: [true, false, false, true, false, false, true, false, true, false, false, true, false, false, true, false],
        snare: [false, false, false, true, false, false, true, false, false, false, false, true, false, false, false, true],
        vocalChop: [true, false, false, false, false, false, true, false, false, false, true, false, false, false, false, false],
        taiko: [true, false, false, false, false, false, false, false, true, false, false, false, false, false, false, false],
        hihatClosed: [true, false, true, false, true, false, true, false, true, false, true, false, true, false, true, false],
      },
    },
    garage: {
      kit: 'garage',
      pat: {
        kick808: [true, false, false, false, false, false, false, false, false, false, true, false, false, false, false, false],
        snare: [false, false, false, false, true, false, false, false, false, false, false, false, true, false, false, false],
        hihatClosed: [false, false, true, true, false, false, true, false, false, false, true, true, false, false, true, false],
        rhodesC: [true, false, false, true, false, false, false, false, false, false, true, false, false, false, false, false],
        subBass: [true, false, false, true, false, false, true, false, false, false, true, false, false, true, false, false],
      },
    },
  };
  const chosen = patterns[style] || patterns.afro;
  return renderPatternToBuffer(chosen.pat, bpm, bars, undefined, chosen.kit);
}

// Extract a tight pad-ready AudioBuffer slice from any source AudioBuffer
export async function sliceAudioBuffer(
  source: AudioBuffer,
  startSec = 0,
  durationSec = 1.5
): Promise<AudioBuffer> {
  const safeStart = Math.max(0, Math.min(Math.max(0, source.duration - 0.1), startSec));
  const safeDur = Math.max(0.15, Math.min(durationSec, source.duration - safeStart));
  const sampleRate = source.sampleRate;
  const offline = new OfflineAudioContext(
    Math.min(2, source.numberOfChannels),
    Math.max(1, Math.ceil(safeDur * sampleRate)),
    sampleRate
  );
  const src = offline.createBufferSource();
  src.buffer = source;
  const gain = offline.createGain();
  gain.gain.setValueAtTime(0.001, 0);
  gain.gain.linearRampToValueAtTime(1.0, 0.008);
  if (safeDur > 0.06) {
    gain.gain.setValueAtTime(1.0, safeDur - 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, safeDur);
  }
  src.connect(gain).connect(offline.destination);
  src.start(0, safeStart, safeDur);
  return offline.startRendering();
}

export async function renderDiscoverSampleSlice(
  style: GlobalGrooveStyle,
  bpm: number,
  startSec = 0,
  durationSec = 1.5
): Promise<AudioBuffer> {
  const full = await renderGrooveBuffer(style, bpm, 2);
  return sliceAudioBuffer(full, startSec, durationSec);
}

// Compact 22050Hz mono 16-bit WAV base64 encoder (~88KB for 2s) for Firestore persistence
export async function encodeAudioBufferSliceToBase64Wav(
  source: AudioBuffer,
  startSec = 0,
  maxDurationSec = 1.8
): Promise<string> {
  const targetRate = 22050;
  const safeStart = Math.max(0, Math.min(Math.max(0, source.duration - 0.1), startSec));
  const safeDur = Math.max(0.15, Math.min(maxDurationSec, source.duration - safeStart));
  const frameCount = Math.max(1, Math.floor(safeDur * targetRate));
  const offline = new OfflineAudioContext(1, frameCount, targetRate);
  const src = offline.createBufferSource();
  src.buffer = source;
  const gain = offline.createGain();
  gain.gain.setValueAtTime(0.001, 0);
  gain.gain.linearRampToValueAtTime(1.0, 0.008);
  if (safeDur > 0.06) {
    gain.gain.setValueAtTime(1.0, safeDur - 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, safeDur);
  }
  src.connect(gain).connect(offline.destination);
  src.start(0, safeStart, safeDur);
  const resampled = await offline.startRendering();

  const wavBlob = audioBufferToWavBlob(resampled);
  const bytes = new Uint8Array(await wavBlob.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function decodeBase64WavToBuffer(
  ctx: BaseAudioContext,
  base64: string
): Promise<AudioBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return ctx.decodeAudioData(bytes.buffer.slice(0));
}

// Convert AudioBuffer -> standard 16-bit PCM WAV Blob
export function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const length = buffer.length * numChannels * 2;
  const arrayBuffer = new ArrayBuffer(44 + length);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + length, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, length, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < buffer.length; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// Analyze vocal AudioBuffer for peak onset timestamps (used by Voice Alignment AI)
export function detectVocalOnsetsMs(buffer: AudioBuffer): number[] {
  const channel = buffer.getChannelData(0);
  const sampleRate = buffer.sampleRate;
  const windowSize = Math.floor(sampleRate * 0.04); // 40ms frames
  const onsets: number[] = [];
  let prevRms = 0;

  for (let i = 0; i < channel.length; i += windowSize) {
    let sum = 0;
    const end = Math.min(i + windowSize, channel.length);
    for (let j = i; j < end; j++) {
      sum += channel[j] * channel[j];
    }
    const rms = Math.sqrt(sum / Math.max(1, end - i));
    if (rms > 0.04 && rms > prevRms * 1.45) {
      const ms = Math.round((i / sampleRate) * 1000);
      if (onsets.length === 0 || ms - onsets[onsets.length - 1] > 180) {
        onsets.push(ms);
      }
    }
    prevRms = rms * 0.7 + prevRms * 0.3;
    if (onsets.length >= 24) break;
  }
  return onsets;
}

export type BeatSignature = '2/4' | '3/4' | '4/4' | '5/4' | '6/8';

export const BEAT_SIGNATURE_CONFIG: Record<
  BeatSignature,
  { beatsPerMeasure: number; subdivisionFactor: number; label: string }
> = {
  '2/4': { beatsPerMeasure: 2, subdivisionFactor: 1, label: '2/4' },
  '3/4': { beatsPerMeasure: 3, subdivisionFactor: 1, label: '3/4' },
  '4/4': { beatsPerMeasure: 4, subdivisionFactor: 1, label: '4/4' },
  '5/4': { beatsPerMeasure: 5, subdivisionFactor: 1, label: '5/4' },
  '6/8': { beatsPerMeasure: 6, subdivisionFactor: 0.5, label: '6/8' },
};

export function triggerMetronomeClick(
  ctx: BaseAudioContext,
  destination: AudioNode,
  when: number,
  isDownbeat: boolean,
  gainAmount = 0.55
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = isDownbeat ? 'triangle' : 'sine';
  const startFreq = isDownbeat ? 1760 : 840;
  const endFreq = isDownbeat ? 1180 : 600;
  const duration = isDownbeat ? 0.056 : 0.032;
  const peakGain = isDownbeat ? Math.min(1, gainAmount * 1.45) : gainAmount * 0.65;

  osc.frequency.setValueAtTime(startFreq, when);
  osc.frequency.exponentialRampToValueAtTime(endFreq, when + duration);

  gain.gain.setValueAtTime(0.001, when);
  gain.gain.linearRampToValueAtTime(peakGain, when + 0.0025);
  gain.gain.exponentialRampToValueAtTime(0.001, when + duration);

  osc.connect(gain).connect(destination);
  osc.start(when);
  osc.stop(when + duration + 0.005);

  // Distinct upper harmonic chime on beat 1 of the measure
  if (isDownbeat) {
    const overtone = ctx.createOscillator();
    const overtoneGain = ctx.createGain();
    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(3520, when);
    overtone.frequency.exponentialRampToValueAtTime(2400, when + 0.042);
    overtoneGain.gain.setValueAtTime(0.001, when);
    overtoneGain.gain.linearRampToValueAtTime(peakGain * 0.35, when + 0.002);
    overtoneGain.gain.exponentialRampToValueAtTime(0.001, when + 0.045);
    overtone.connect(overtoneGain).connect(destination);
    overtone.start(when);
    overtone.stop(when + 0.05);
  }
}

export interface MasterTrackMetadata {
  artist: string;
  title: string;
  source?: string;
  isPlaying: boolean;
  updatedAtMs: number;
}

let currentMasterMetadata: MasterTrackMetadata | null = null;
const metadataListeners = new Set<(meta: MasterTrackMetadata | null) => void>();

function notifyMetadataListeners(): void {
  metadataListeners.forEach((listener) => {
    try {
      listener(currentMasterMetadata);
    } catch {
      // ignore subscriber errors cleanly
    }
  });
}

export function setMasterPlaybackMetadata(
  meta: Omit<MasterTrackMetadata, 'updatedAtMs'>
): void {
  const nextArtist = meta.artist.trim() || 'SoundDeck Studio';
  const nextTitle = meta.title.trim() || 'Untitled Session';
  if (
    currentMasterMetadata &&
    currentMasterMetadata.artist === nextArtist &&
    currentMasterMetadata.title === nextTitle &&
    currentMasterMetadata.source === meta.source &&
    currentMasterMetadata.isPlaying === meta.isPlaying
  ) {
    return;
  }
  currentMasterMetadata = {
    artist: nextArtist,
    title: nextTitle,
    source: meta.source,
    isPlaying: meta.isPlaying,
    updatedAtMs: Date.now(),
  };
  notifyMetadataListeners();
}

export function clearMasterPlaybackMetadata(source?: string): void {
  if (!currentMasterMetadata) return;
  if (source && currentMasterMetadata.source !== source) return;
  currentMasterMetadata = {
    ...currentMasterMetadata,
    isPlaying: false,
    updatedAtMs: Date.now(),
  };
  notifyMetadataListeners();
}

export function getMasterPlaybackMetadata(): MasterTrackMetadata | null {
  return currentMasterMetadata;
}

export interface GlobalArtistInstrumental {
  id: string;
  artistName: string;
  trackTitle: string;
  genre: string;
  bpm: number;
  grooveStyle: GlobalGrooveStyle;
  description: string;
}

export const GLOBAL_ARTIST_INSTRUMENTALS: GlobalArtistInstrumental[] = [
  { id: 'burna_afro', artistName: 'Burna Boy', trackTitle: 'African Giant Afro-Groove', genre: 'Afrobeat', bpm: 108, grooveStyle: 'afro', description: 'Warm log bass, syncopated percussion & brass stabs' },
  { id: 'drake_trap', artistName: 'Drake / OVO', trackTitle: 'Toronto Midnight Trap Beat', genre: 'Trap', bpm: 130, grooveStyle: 'trap', description: 'Deep 808 sub bass, rolling hi-hats & dark atmospheric pads' },
  { id: 'wizkid_vibe', artistName: 'Wizkid', trackTitle: 'Starboy Smooth Vibe', genre: 'Afrobeat', bpm: 112, grooveStyle: 'afro', description: 'Mellow guitar pluck, rhythmic shaker & bouncy kick' },
  { id: 'amapiano_log', artistName: 'Major League DJz', trackTitle: 'Johannesburg Log Drum Bounce', genre: 'Amapiano', bpm: 114, grooveStyle: 'house', description: 'Signature percussive log drum bass, log shakers & piano chords' },
  { id: 'travis_psyh', artistName: 'Travis Scott', trackTitle: 'Astroworld Cosmic Beat', genre: 'Trap', bpm: 140, grooveStyle: 'trap', description: 'Distorted 808s, reverb flange percussion & synth leads' },
  { id: 'badbunny_reggae', artistName: 'Bad Bunny', trackTitle: 'Puerto Rico Dembow Rhythm', genre: 'Reggaeton', bpm: 95, grooveStyle: 'afro', description: 'Classic dembow rhythm, heavy sub bass and dancehall flavor' },
  { id: 'davido_hit', artistName: 'Davido', trackTitle: '30BG Stadium Anthem Beat', genre: 'Afrobeat', bpm: 116, grooveStyle: 'afro', description: 'High-energy horns, driving kick drum and energetic percussion' },
  { id: 'bongo_flava', artistName: 'Diamond Platnumz', trackTitle: 'Dar es Salaam Swahili Beat', genre: 'Bongo Flava', bpm: 105, grooveStyle: 'afro', description: 'Melodic piano riffs, tropical marimba and infectious groove' },
  { id: 'k_pop_synth', artistName: 'BTS / NewJeans Style', trackTitle: 'Seoul Neon Synth Groove', genre: 'Pop', bpm: 122, grooveStyle: 'house', description: 'Bright synth leads, crisp electronic claps and vibrant rhythm' },
  { id: 'drill_uk', artistName: 'Central Cee Style', trackTitle: 'London Slide Drill Beat', genre: 'Drill', bpm: 142, grooveStyle: 'trap', description: 'Sliding 808 sub bass, triplet hi-hats and cinematic strings' },
];

export function subscribeMasterPlaybackMetadata(
  listener: (meta: MasterTrackMetadata | null) => void
): () => void {
  metadataListeners.add(listener);
  listener(currentMasterMetadata);
  return () => {
    metadataListeners.delete(listener);
  };
}

export function calculateBarDurationSec(bpm: number, timeSignature: '4/4' | '3/4' | '6/8'): number {
  const safeBpm = Math.max(40, bpm);
  const beatSec = 60 / safeBpm;
  if (timeSignature === '3/4') return beatSec * 3;
  if (timeSignature === '6/8') return beatSec * 3;
  return beatSec * 4;
}

export async function snapAudioBufferToGrid(
  source: AudioBuffer,
  bpm: number,
  timeSignature: '4/4' | '3/4' | '6/8',
  targetBars = 1
): Promise<AudioBuffer> {
  const barDur = calculateBarDurationSec(bpm, timeSignature);
  const targetDurationSec = Math.max(0.25, barDur * targetBars);
  const sampleRate = source.sampleRate || 44100;
  const frameCount = Math.max(1, Math.floor(targetDurationSec * sampleRate));

  const offline = new OfflineAudioContext(source.numberOfChannels, frameCount, sampleRate);
  const src = offline.createBufferSource();
  src.buffer = source;

  const gain = offline.createGain();
  const safeDur = Math.min(source.duration, targetDurationSec);

  gain.gain.setValueAtTime(0.001, 0);
  gain.gain.linearRampToValueAtTime(1.0, 0.01);
  if (safeDur > 0.08) {
    gain.gain.setValueAtTime(1.0, safeDur - 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, safeDur);
  }

  src.connect(gain).connect(offline.destination);
  src.start(0, 0, safeDur);

  return offline.startRendering();
}


