// Tone.js Virtual Instruments & Offline MIDI-to-AudioBuffer Renderer
import * as Tone from 'tone';
import type { InstrumentId, MidiNote } from '../types/studioPro';
import { getAudioContext, getStudioMasterNode } from './studioAudio';

export const INSTRUMENT_CATALOG: {
  id: InstrumentId;
  name: string;
  subtitle: string;
  category: 'bass' | 'keys' | 'lead' | 'african_perc' | 'brass';
}[] = [
  { id: '808_sub', name: '808 Sub Glide', subtitle: 'Deep Nairobi Drill / Trap bass', category: 'bass' },
  { id: 'rhodes_ep', name: 'Midnight Rhodes EP', subtitle: 'Warm Afro / R&B electric piano', category: 'keys' },
  { id: 'synth_lead', name: 'Neon Synth Lead', subtitle: 'Futuristic poly / pluck lead', category: 'lead' },
  { id: 'kalimba_log', name: 'African Kalimba & Log', subtitle: 'Amapiano log drum & coastal thumb piano', category: 'african_perc' },
  { id: 'brass_stab', name: 'Studio Brass Stab', subtitle: 'Gengetone / Dancehall / Gospel horns', category: 'brass' },
  { id: 'gospel_organ', name: 'Gospel Drawbar Organ', subtitle: 'Warm harmonic organ sustains', category: 'keys' },
];

export function midiToNoteName(midi: number): string {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const note = names[((midi % 12) + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  return `${note}${octave}`;
}

function buildToneInstrumentForPlayback(
  instrument: InstrumentId,
  masterTarget: AudioNode
): {
  trigger: (noteName: string, durSec: number, velocity: number, time?: number) => void;
  dispose: () => void;
} {
  switch (instrument) {
    case '808_sub': {
      const synth = new Tone.MonoSynth({
        oscillator: { type: 'sine' },
        envelope: { attack: 0.008, decay: 0.45, sustain: 0.35, release: 0.35 },
        filter: { Q: 2, type: 'lowpass', rolloff: -24 },
        filterEnvelope: { attack: 0.01, decay: 0.2, sustain: 0.2, release: 0.3, baseFrequency: 95, octaves: 2.5 },
      });
      Tone.connect(synth, masterTarget);
      synth.volume.value = -4;
      return {
        trigger: (n, d, v, t) => synth.triggerAttackRelease(n, d, t, v),
        dispose: () => synth.dispose(),
      };
    }
    case 'rhodes_ep': {
      const synth = new Tone.PolySynth(Tone.FMSynth, {
        harmonicity: 2,
        modulationIndex: 2.2,
        envelope: { attack: 0.012, decay: 0.5, sustain: 0.3, release: 0.65 },
        modulationEnvelope: { attack: 0.01, decay: 0.25, sustain: 0.1, release: 0.3 },
      });
      Tone.connect(synth, masterTarget);
      synth.volume.value = -7;
      return {
        trigger: (n, d, v, t) => synth.triggerAttackRelease(n, d, t, v),
        dispose: () => synth.dispose(),
      };
    }
    case 'synth_lead': {
      const synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'sawtooth' },
        envelope: { attack: 0.015, decay: 0.22, sustain: 0.45, release: 0.35 },
      });
      Tone.connect(synth, masterTarget);
      synth.volume.value = -9;
      return {
        trigger: (n, d, v, t) => synth.triggerAttackRelease(n, d, t, v),
        dispose: () => synth.dispose(),
      };
    }
    case 'kalimba_log': {
      const synth = new Tone.PolySynth(Tone.MembraneSynth, {
        pitchDecay: 0.055,
        octaves: 3.2,
        oscillator: { type: 'sine' },
        envelope: { attack: 0.004, decay: 0.36, sustain: 0.04, release: 0.28 },
      });
      Tone.connect(synth, masterTarget);
      synth.volume.value = -5;
      return {
        trigger: (n, d, v, t) => synth.triggerAttackRelease(n, d, t, v),
        dispose: () => synth.dispose(),
      };
    }
    case 'brass_stab': {
      const synth = new Tone.PolySynth(Tone.AMSynth, {
        harmonicity: 1.5,
        envelope: { attack: 0.03, decay: 0.25, sustain: 0.5, release: 0.25 },
      });
      Tone.connect(synth, masterTarget);
      synth.volume.value = -7;
      return {
        trigger: (n, d, v, t) => synth.triggerAttackRelease(n, d, t, v),
        dispose: () => synth.dispose(),
      };
    }
    case 'gospel_organ':
    default: {
      const synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'triangle8' },
        envelope: { attack: 0.025, decay: 0.2, sustain: 0.78, release: 0.4 },
      });
      Tone.connect(synth, masterTarget);
      synth.volume.value = -7;
      return {
        trigger: (n, d, v, t) => synth.triggerAttackRelease(n, d, t, v),
        dispose: () => synth.dispose(),
      };
    }
  }
}

export async function auditionMidiNoteWithTone(
  midiPitch: number,
  instrument: InstrumentId,
  durationSec = 0.35,
  velocity = 0.85
): Promise<void> {
  const ctx = getAudioContext();
  if (Tone.getContext().rawContext !== ctx) {
    Tone.setContext(ctx, false);
  }
  await Tone.start();
  const voice = buildToneInstrumentForPlayback(instrument, getStudioMasterNode(ctx));
  const noteName = midiToNoteName(midiPitch);
  voice.trigger(noteName, durationSec, velocity);
  window.setTimeout(() => {
    voice.dispose();
  }, Math.round((durationSec + 1.1) * 1000));
}

export async function auditionChordWithTone(
  midiNotes: number[],
  instrument: InstrumentId = 'rhodes_ep',
  durationSec = 0.85
): Promise<void> {
  if (midiNotes.length === 0) return;
  const ctx = getAudioContext();
  if (Tone.getContext().rawContext !== ctx) {
    Tone.setContext(ctx, false);
  }
  await Tone.start();
  const voice = buildToneInstrumentForPlayback(instrument, getStudioMasterNode(ctx));
  const now = Tone.now();
  midiNotes.forEach((m) => {
    voice.trigger(midiToNoteName(m), durationSec, 0.75, now);
  });
  window.setTimeout(() => {
    voice.dispose();
  }, Math.round((durationSec + 1.2) * 1000));
}

export interface MidiRenderOptions {
  swingPct?: number;
  seed?: number;
  stereoSpread?: number;
}

function seededUnitFloat(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function triggerMidiNoteVoice(
  ctx: BaseAudioContext,
  destination: AudioNode,
  note: MidiNote,
  startSec: number,
  durSec: number,
  prevGlideFreq?: number,
  panAmount = 0
): void {
  const safeStart = Math.max(0.001, startSec);
  const safeDur = Math.max(0.05, durSec);
  const freq = 440 * Math.pow(2, (note.pitch - 69) / 12);
  const ratchetCount = Math.max(1, Math.min(4, note.ratchet ?? 1));
  const subDur = safeDur / ratchetCount;
  const baseVel = Math.max(0.1, Math.min(1, note.velocity));

  let outNode: AudioNode = destination;
  if (typeof ctx.createStereoPanner === 'function' && Math.abs(panAmount) > 0.01) {
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-0.85, Math.min(0.85, panAmount)), safeStart);
    panner.connect(destination);
    outNode = panner;
  }

  for (let r = 0; r < ratchetCount; r++) {
    const hitStart = safeStart + r * subDur;
    const hitDur = ratchetCount > 1 ? Math.max(0.04, subDur * 0.92) : safeDur;
    // Expressive crescendo across ratchet rolls
    const ratchetGainScale = ratchetCount > 1 ? 0.65 + (0.35 * (r + 1)) / ratchetCount : 1.0;
    const vel = baseVel * ratchetGainScale;
    const shouldGlide = Boolean(note.glide && prevGlideFreq && r === 0 && prevGlideFreq > 20);
    const glideDur = Math.min(0.11, hitDur * 0.45);

    if (note.instrument === '808_sub') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      if (shouldGlide && prevGlideFreq) {
        osc.frequency.setValueAtTime(prevGlideFreq, hitStart);
        osc.frequency.exponentialRampToValueAtTime(Math.max(28, freq), hitStart + glideDur);
      } else {
        osc.frequency.setValueAtTime(freq * 1.45, hitStart);
        osc.frequency.exponentialRampToValueAtTime(Math.max(28, freq), hitStart + 0.045);
      }

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, hitStart);
      g.gain.linearRampToValueAtTime(0.92 * vel, hitStart + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, hitStart + hitDur + 0.16);

      osc.connect(g).connect(outNode);
      osc.start(hitStart);
      osc.stop(hitStart + hitDur + 0.18);
    } else if (note.instrument === 'kalimba_log') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      if (shouldGlide && prevGlideFreq) {
        osc.frequency.setValueAtTime(prevGlideFreq, hitStart);
        osc.frequency.exponentialRampToValueAtTime(Math.max(45, freq), hitStart + glideDur);
      } else {
        osc.frequency.setValueAtTime(freq * 1.85, hitStart);
        osc.frequency.exponentialRampToValueAtTime(Math.max(45, freq), hitStart + 0.055);
      }

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.84 * vel, hitStart);
      g.gain.exponentialRampToValueAtTime(0.001, hitStart + Math.min(0.42, hitDur + 0.11));

      osc.connect(g).connect(outNode);
      osc.start(hitStart);
      osc.stop(hitStart + Math.min(0.45, hitDur + 0.14));
    } else if (note.instrument === 'rhodes_ep' || note.instrument === 'gospel_organ') {
      const carrier = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      carrier.type = note.instrument === 'gospel_organ' ? 'triangle' : 'sine';
      overtone.type = note.instrument === 'gospel_organ' ? 'sine' : 'triangle';

      if (shouldGlide && prevGlideFreq) {
        carrier.frequency.setValueAtTime(prevGlideFreq, hitStart);
        carrier.frequency.exponentialRampToValueAtTime(freq, hitStart + glideDur);
        overtone.frequency.setValueAtTime(prevGlideFreq * 2, hitStart);
        overtone.frequency.exponentialRampToValueAtTime(freq * 2, hitStart + glideDur);
      } else {
        carrier.frequency.setValueAtTime(freq, hitStart);
        overtone.frequency.setValueAtTime(freq * 2, hitStart);
      }

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(note.instrument === 'gospel_organ' ? 3200 : 2450, hitStart);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, hitStart);
      g.gain.linearRampToValueAtTime(0.38 * vel, hitStart + 0.016);
      g.gain.exponentialRampToValueAtTime(0.001, hitStart + hitDur + 0.22);

      const overGain = ctx.createGain();
      overGain.gain.value = 0.24;

      carrier.connect(filter);
      overtone.connect(overGain).connect(filter);
      filter.connect(g).connect(outNode);

      carrier.start(hitStart);
      overtone.start(hitStart);
      carrier.stop(hitStart + hitDur + 0.25);
      overtone.stop(hitStart + hitDur + 0.25);
    } else {
      // synth_lead or brass_stab
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc2.type = 'sawtooth';

      if (shouldGlide && prevGlideFreq) {
        osc1.frequency.setValueAtTime(prevGlideFreq, hitStart);
        osc1.frequency.exponentialRampToValueAtTime(freq, hitStart + glideDur);
        osc2.frequency.setValueAtTime(prevGlideFreq * 1.005, hitStart);
        osc2.frequency.exponentialRampToValueAtTime(freq * 1.005, hitStart + glideDur);
      } else {
        osc1.frequency.setValueAtTime(freq, hitStart);
        osc2.frequency.setValueAtTime(freq * 1.005, hitStart);
      }

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(note.instrument === 'brass_stab' ? 2800 : 4200, hitStart);
      lp.frequency.exponentialRampToValueAtTime(1100, hitStart + hitDur);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, hitStart);
      g.gain.linearRampToValueAtTime(0.28 * vel, hitStart + 0.014);
      g.gain.exponentialRampToValueAtTime(0.001, hitStart + hitDur + 0.13);

      osc1.connect(lp);
      osc2.connect(lp);
      lp.connect(g).connect(outNode);

      osc1.start(hitStart);
      osc2.start(hitStart);
      osc1.stop(hitStart + hitDur + 0.15);
      osc2.stop(hitStart + hitDur + 0.15);
    }
  }
}

// Offline Web Audio polyphonic renderer (deterministic & fast for timeline bouncing and export)
export async function renderMidiNotesToAudioBuffer(
  notes: MidiNote[],
  bpm: number,
  totalSteps = 32,
  sampleRate = 44100,
  options?: MidiRenderOptions
): Promise<AudioBuffer> {
  const stepSec = 60 / Math.max(40, Math.min(240, bpm)) / 4;
  const swingPct = Math.max(0, Math.min(50, options?.swingPct ?? 0));
  const stereoSpread = Math.max(0, Math.min(1, options?.stereoSpread ?? 0.35));
  const seedBase = options?.seed ?? 1337;
  const totalDur = Math.max(1.0, totalSteps * stepSec + 0.75);
  const offline = new OfflineAudioContext(2, Math.ceil(totalDur * sampleRate), sampleRate);

  const master = offline.createGain();
  master.gain.value = 0.82;
  master.connect(offline.destination);

  // Sort by startStep so portamento/glide resolves smoothly from preceding note
  const sorted = [...notes].sort((a, b) => a.startStep - b.startStep || a.pitch - b.pitch);
  const lastPitchByInst = new Map<InstrumentId, number>();

  sorted.forEach((note, idx) => {
    const prob = note.probability ?? 1;
    if (prob < 1 && seededUnitFloat(seedBase + idx * 17 + note.startStep * 31 + note.pitch) > prob) {
      return;
    }

    const swingOffsetSec = note.startStep % 2 === 1 ? (swingPct / 100) * (stepSec * 0.65) : 0;
    const microOffsetSec = ((note.microShiftPct ?? 0) / 100) * stepSec;
    const startSec = Math.max(0.001, note.startStep * stepSec + swingOffsetSec + microOffsetSec);
    const durSec = Math.max(0.06, note.durationSteps * stepSec);

    const prevPitch = lastPitchByInst.get(note.instrument);
    const prevFreq = prevPitch !== undefined ? 440 * Math.pow(2, (prevPitch - 69) / 12) : undefined;
    lastPitchByInst.set(note.instrument, note.pitch);

    // Gentle pitch-dependent stereo spread while keeping bass centered
    const pan =
      note.instrument === '808_sub'
        ? 0
        : (((note.pitch - 60) / 24) * 0.5 + ((idx % 2 === 0 ? -1 : 1) * 0.12)) * stereoSpread;

    triggerMidiNoteVoice(offline, master, note, startSec, durSec, prevFreq, pan);
  });

  return offline.startRendering();
}
