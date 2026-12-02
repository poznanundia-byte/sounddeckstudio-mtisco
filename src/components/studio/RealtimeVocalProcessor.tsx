import { useEffect, useRef, useState } from 'react';
import {
  Mic,
  Square,
  Headphones,
  Sliders,
  Sparkles,
  Volume2,
  Plus,
  Play,
  AlertCircle,
  Activity,
} from 'lucide-react';
import { getAudioContext } from '../../audio/studioAudio';
import type { VocalTakeItem } from './VocalIntelligencePanel';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const SCALE_INTERVALS: Record<string, number[]> = {
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  pentatonic: [0, 2, 4, 7, 9],
};

function buildStereoReverbImpulse(
  ctx: AudioContext,
  decaySec: number,
  dampingHz: number
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1024, Math.floor(sampleRate * decaySec));
  const impulse = ctx.createBuffer(2, length, sampleRate);
  const lpCoeff = Math.min(0.95, Math.max(0.05, dampingHz / (sampleRate * 0.5)));

  for (let ch = 0; ch < 2; ch++) {
    const channelData = impulse.getChannelData(ch);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const env = Math.pow(1 - i / length, 2.4);
      const white = (Math.random() * 2 - 1) * env;
      last = last + lpCoeff * (white - last);
      channelData[i] = last;
    }
  }
  return impulse;
}

function detectAutocorrelationPitch(buf: Float32Array, sampleRate: number): number | null {
  let rms = 0;
  for (let i = 0; i < buf.length; i++) {
    rms += buf[i] * buf[i];
  }
  rms = Math.sqrt(rms / buf.length);
  if (rms < 0.015) return null;

  const minLag = Math.floor(sampleRate / 950); // ~950Hz max vocal
  const maxLag = Math.min(Math.floor(buf.length / 2), Math.floor(sampleRate / 70)); // ~70Hz min vocal
  let bestOffset = -1;
  let bestCorr = 0;

  for (let offset = minLag; offset <= maxLag; offset++) {
    let corr = 0;
    let energy = 0;
    for (let i = 0; i < buf.length - offset; i++) {
      corr += buf[i] * buf[i + offset];
      energy += buf[i] * buf[i] + buf[i + offset] * buf[i + offset];
    }
    const norm = energy > 0 ? (2 * corr) / energy : 0;
    if (norm > bestCorr) {
      bestCorr = norm;
      bestOffset = offset;
    }
  }

  if (bestCorr > 0.62 && bestOffset > 0) {
    return sampleRate / bestOffset;
  }
  return null;
}

function snapMidiToScale(midiFloat: number, rootPitchClass: number, scaleKey: string): number {
  const intervals = SCALE_INTERVALS[scaleKey] || SCALE_INTERVALS.chromatic;
  const rounded = Math.round(midiFloat);
  let bestMidi = rounded;
  let bestDist = Infinity;

  for (let candidate = rounded - 6; candidate <= rounded + 6; candidate++) {
    const pc = ((candidate - rootPitchClass) % 12 + 12) % 12;
    if (intervals.includes(pc)) {
      const dist = Math.abs(candidate - midiFloat);
      if (dist < bestDist) {
        bestDist = dist;
        bestMidi = candidate;
      }
    }
  }
  return bestMidi;
}

interface RealtimeVocalProcessorProps {
  onSendTakeToTimeline: (take: VocalTakeItem) => void;
}

export function RealtimeVocalProcessor({ onSendTakeToTimeline }: RealtimeVocalProcessorProps) {
  const [engineActive, setEngineActive] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [monitorHeadphones, setMonitorHeadphones] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Pitch correction controls
  const [pitchEnabled, setPitchEnabled] = useState(true);
  const [rootNoteIdx, setRootNoteIdx] = useState(0); // 0 = C
  const [scaleId, setScaleId] = useState<'chromatic' | 'major' | 'minor' | 'pentatonic'>('minor');
  const [retuneStrength, setRetuneStrength] = useState(0.75); // 0..1

  // Compressor controls
  const [compThresholdDb, setCompThresholdDb] = useState(-22);
  const [compRatio, setCompRatio] = useState(4.5);

  // Reverb controls
  const [reverbMix, setReverbMix] = useState(0.28);
  const [reverbDecaySec, setReverbDecaySec] = useState(1.8);

  // Live meters
  const [detectedNoteLabel, setDetectedNoteLabel] = useState<string>('--');
  const [centsError, setCentsError] = useState<number>(0);
  const [inputRmsPct, setInputRmsPct] = useState<number>(0);
  const [gainReductionDb, setGainReductionDb] = useState<number>(0);
  const [recordedTake, setRecordedTake] = useState<VocalTakeItem | null>(null);

  // Web Audio refs
  const streamRef = useRef<MediaStream | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const compressorRef = useRef<DynamicsCompressorNode | null>(null);
  const convolverRef = useRef<ConvolverNode | null>(null);
  const dryGainRef = useRef<GainNode | null>(null);
  const wetGainRef = useRef<GainNode | null>(null);
  const monitorGainRef = useRef<GainNode | null>(null);
  const recordDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const pitchNodeRef = useRef<ScriptProcessorNode | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number | null>(null);

  // Pitch shifter state shared with ScriptProcessor callback
  const pitchRatioRef = useRef<number>(1.0);
  const pitchEnabledRef = useRef<boolean>(pitchEnabled);
  const retuneStrengthRef = useRef<number>(retuneStrength);
  const rootNoteRef = useRef<number>(rootNoteIdx);
  const scaleIdRef = useRef<string>(scaleId);

  pitchEnabledRef.current = pitchEnabled;
  retuneStrengthRef.current = retuneStrength;
  rootNoteRef.current = rootNoteIdx;
  scaleIdRef.current = scaleId;

  // Live parameter updates
  useEffect(() => {
    const ctx = getAudioContext();
    if (compressorRef.current) {
      compressorRef.current.threshold.setTargetAtTime(compThresholdDb, ctx.currentTime, 0.02);
      compressorRef.current.ratio.setTargetAtTime(compRatio, ctx.currentTime, 0.02);
    }
  }, [compThresholdDb, compRatio]);

  useEffect(() => {
    const ctx = getAudioContext();
    if (dryGainRef.current && wetGainRef.current) {
      wetGainRef.current.gain.setTargetAtTime(reverbMix, ctx.currentTime, 0.02);
      dryGainRef.current.gain.setTargetAtTime(1 - reverbMix * 0.45, ctx.currentTime, 0.02);
    }
  }, [reverbMix]);

  useEffect(() => {
    if (!engineActive || !convolverRef.current) return;
    const ctx = getAudioContext();
    convolverRef.current.buffer = buildStereoReverbImpulse(ctx, reverbDecaySec, 6500);
  }, [reverbDecaySec, engineActive]);

  useEffect(() => {
    const ctx = getAudioContext();
    if (monitorGainRef.current) {
      monitorGainRef.current.gain.setTargetAtTime(monitorHeadphones ? 0.9 : 0.0, ctx.currentTime, 0.02);
    }
  }, [monitorHeadphones]);

  const stopEngine = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    try {
      pitchNodeRef.current?.disconnect();
      sourceNodeRef.current?.disconnect();
      compressorRef.current?.disconnect();
      convolverRef.current?.disconnect();
      dryGainRef.current?.disconnect();
      wetGainRef.current?.disconnect();
      monitorGainRef.current?.disconnect();
    } catch {
      // ignore disconnect errors
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setEngineActive(false);
    setIsRecording(false);
    setInputRmsPct(0);
    setDetectedNoteLabel('--');
    setCentsError(0);
    setGainReductionDb(0);
  };

  useEffect(() => {
    return () => {
      stopEngine();
    };
  }, []);

  const startEngine = async () => {
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      streamRef.current = stream;

      const ctx = getAudioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;

      // Dual-tap ring-buffer pitch correction processor
      const bufferSize = 1024;
      const pitchProcessor = ctx.createScriptProcessor(bufferSize, 1, 1);
      const ringLen = 4096;
      const ringBuf = new Float32Array(ringLen);
      let writePos = 0;
      let phaseA = 0;
      const grainSize = 1024;

      pitchProcessor.onaudioprocess = (event) => {
        const input = event.inputBuffer.getChannelData(0);
        const output = event.outputBuffer.getChannelData(0);

        if (!pitchEnabledRef.current || Math.abs(pitchRatioRef.current - 1.0) < 0.004) {
          output.set(input);
          return;
        }

        const ratio = pitchRatioRef.current;
        const speedDelta = (1 - ratio) / grainSize;

        for (let i = 0; i < input.length; i++) {
          ringBuf[writePos] = input[i];
          phaseA = (phaseA + speedDelta) % 1;
          if (phaseA < 0) phaseA += 1;
          const phaseB = (phaseA + 0.5) % 1;

          const delayA = phaseA * grainSize;
          const delayB = phaseB * grainSize;

          const readIdxA = (writePos - delayA + ringLen) % ringLen;
          const readIdxB = (writePos - delayB + ringLen) % ringLen;

          const iA0 = Math.floor(readIdxA);
          const fA = readIdxA - iA0;
          const sampA =
            ringBuf[iA0 % ringLen] * (1 - fA) + ringBuf[(iA0 + 1) % ringLen] * fA;

          const iB0 = Math.floor(readIdxB);
          const fB = readIdxB - iB0;
          const sampB =
            ringBuf[iB0 % ringLen] * (1 - fB) + ringBuf[(iB0 + 1) % ringLen] * fB;

          const winA = 0.5 - 0.5 * Math.cos(2 * Math.PI * phaseA);
          const winB = 1 - winA;

          output[i] = sampA * winA + sampB * winB;
          writePos = (writePos + 1) % ringLen;
        }
      };

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = compThresholdDb;
      compressor.knee.value = 18;
      compressor.ratio.value = compRatio;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.18;

      const convolver = ctx.createConvolver();
      convolver.buffer = buildStereoReverbImpulse(ctx, reverbDecaySec, 6500);

      const dryGain = ctx.createGain();
      dryGain.gain.value = 1 - reverbMix * 0.45;

      const wetGain = ctx.createGain();
      wetGain.gain.value = reverbMix;

      const busMerge = ctx.createGain();
      busMerge.gain.value = 1.0;

      const monitorGain = ctx.createGain();
      monitorGain.gain.value = monitorHeadphones ? 0.9 : 0.0;

      const recordDest = ctx.createMediaStreamDestination();

      // Signal Chain: Mic -> Analyser -> Pitch Processor -> Compressor -> (Dry + Convolver Reverb) -> BusMerge -> (Monitor + RecordDest)
      src.connect(analyser);
      analyser.connect(pitchProcessor);
      pitchProcessor.connect(compressor);
      compressor.connect(dryGain);
      compressor.connect(convolver);
      convolver.connect(wetGain);
      dryGain.connect(busMerge);
      wetGain.connect(busMerge);
      busMerge.connect(monitorGain);
      monitorGain.connect(ctx.destination);
      busMerge.connect(recordDest);

      sourceNodeRef.current = src;
      analyserRef.current = analyser;
      pitchNodeRef.current = pitchProcessor;
      compressorRef.current = compressor;
      convolverRef.current = convolver;
      dryGainRef.current = dryGain;
      wetGainRef.current = wetGain;
      monitorGainRef.current = monitorGain;
      recordDestRef.current = recordDest;

      setEngineActive(true);

      const timeDomain = new Float32Array(analyser.fftSize);
      const tickMeters = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getFloatTimeDomainData(timeDomain);

        let sum = 0;
        for (let i = 0; i < timeDomain.length; i++) sum += timeDomain[i] * timeDomain[i];
        const rms = Math.sqrt(sum / timeDomain.length);
        setInputRmsPct(Math.min(100, Math.round(rms * 380)));

        const freq = detectAutocorrelationPitch(timeDomain, ctx.sampleRate);
        if (freq && freq >= 70 && freq <= 950) {
          const midiFloat = 69 + 12 * Math.log2(freq / 440);
          const targetMidi = snapMidiToScale(midiFloat, rootNoteRef.current, scaleIdRef.current);
          const noteIndex = ((targetMidi % 12) + 12) % 12;
          const octave = Math.floor(targetMidi / 12) - 1;
          setDetectedNoteLabel(`${NOTE_NAMES[noteIndex]}${octave}`);

          const cents = Math.round((midiFloat - targetMidi) * 100);
          setCentsError(cents);

          const semitoneDiff = (targetMidi - midiFloat) * retuneStrengthRef.current;
          const targetRatio = Math.pow(2, semitoneDiff / 12);
          pitchRatioRef.current = Math.max(0.75, Math.min(1.35, targetRatio));
        } else {
          pitchRatioRef.current = 1.0;
        }

        if (compressorRef.current) {
          setGainReductionDb(Number(Math.abs(compressorRef.current.reduction).toFixed(1)));
        }

        rafRef.current = requestAnimationFrame(tickMeters);
      };
      rafRef.current = requestAnimationFrame(tickMeters);
    } catch (err) {
      console.error('Vocal Processor Mic Error:', err);
      setErrorMsg('Could not access microphone. Please allow mic permissions in your browser.');
      stopEngine();
    }
  };

  const toggleRecording = () => {
    if (!engineActive || !recordDestRef.current) return;

    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }

    try {
      chunksRef.current = [];
      const rec = new MediaRecorder(recordDestRef.current.stream);
      rec.ondataavailable = (evt) => {
        if (evt.data.size > 0) chunksRef.current.push(evt.data);
      };
      rec.onstop = async () => {
        try {
          const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
          const arrBuf = await blob.arrayBuffer();
          const ctx = getAudioContext();
          const decoded = await ctx.decodeAudioData(arrBuf);
          const take: VocalTakeItem = {
            id: `rt_vocal_${Date.now()}`,
            label: `Live Processed Vocal (${NOTE_NAMES[rootNoteIdx]} ${scaleId})`,
            buffer: decoded,
            punchInSec: 0,
            createdAtIso: new Date().toISOString(),
          };
          setRecordedTake(take);
        } catch (decodeErr) {
          console.error('Failed to decode recorded vocal take:', decodeErr);
          setErrorMsg('Recorded audio could not be decoded. Please try a longer vocal take.');
        }
      };
      mediaRecorderRef.current = rec;
      rec.start(150);
      setIsRecording(true);
    } catch (err) {
      console.error('MediaRecorder start failed:', err);
      setErrorMsg('Recording failed to start on this browser.');
    }
  };

  const previewRecordedTake = () => {
    if (!recordedTake) return;
    const ctx = getAudioContext();
    const src = ctx.createBufferSource();
    src.buffer = recordedTake.buffer;
    src.connect(ctx.destination);
    src.start();
  };

  return (
    <div className="rounded-xl border border-[#232833] bg-[#13161B] p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#232833]">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm sm:text-base font-bold text-slate-100">
                Real-Time Live Vocal Processor
              </h3>
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                  engineActive
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-slate-800 text-slate-400 border-slate-700'
                }`}
              >
                {engineActive ? 'DSP ENGINE LIVE' : 'STANDBY'}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Live microphone Pitch Correction, Studio Compression &amp; Stereo Reverb during vocal recording
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => (engineActive ? stopEngine() : void startEngine())}
            className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors ${
              engineActive
                ? 'bg-rose-600 hover:bg-rose-500 text-white'
                : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold'
            }`}
          >
            <Mic className="w-4 h-4" />
            <span>{engineActive ? 'Stop Mic DSP' : 'Enable Live Mic DSP'}</span>
          </button>

          <button
            type="button"
            disabled={!engineActive}
            onClick={() => setMonitorHeadphones((prev) => !prev)}
            className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-40 ${
              monitorHeadphones
                ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                : 'bg-[#0B0D10] border-[#232833] text-slate-300'
            }`}
          >
            <Headphones className="w-4 h-4" />
            <span>{monitorHeadphones ? 'Monitor: ON' : 'Monitor: OFF'}</span>
          </button>

          <button
            type="button"
            disabled={!engineActive}
            onClick={toggleRecording}
            className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all disabled:opacity-40 ${
              isRecording
                ? 'bg-rose-500 text-white animate-pulse'
                : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
            }`}
          >
            {isRecording ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-3.5 h-3.5" />}
            <span>{isRecording ? 'Stop Rec' : 'Record Processed Vocal'}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="px-3.5 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Live Telemetry Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833]">
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="flex items-center gap-1">
              <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
              Mic Input Level
            </span>
            <span className="font-mono text-slate-200">{inputRmsPct}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-emerald-500 via-amber-400 to-rose-500 transition-all duration-75"
              style={{ width: `${inputRmsPct}%` }}
            />
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-center gap-4 border-y sm:border-y-0 sm:border-x border-[#232833] py-2 sm:py-0 px-3">
          <div className="text-center">
            <div className="text-[10px] uppercase text-slate-500">Detected Note</div>
            <div className="text-lg font-mono font-extrabold text-amber-400">
              {detectedNoteLabel}
            </div>
          </div>
          <div className="text-center">
            <div className="text-[10px] uppercase text-slate-500">Pitch Drift</div>
            <div className="text-sm font-mono font-semibold text-cyan-300">
              {centsError > 0 ? `+${centsError}¢` : `${centsError}¢`}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between px-2">
          <div>
            <div className="text-[10px] uppercase text-slate-500">Comp Gain Reduction</div>
            <div className="text-sm font-mono font-bold text-rose-400">
              -{gainReductionDb} dB
            </div>
          </div>
          <span className="text-[11px] text-slate-400 font-mono">
            {pitchEnabled ? 'Auto-Tune Active' : 'Bypass'}
          </span>
        </div>
      </div>

      {/* DSP Chain Controls: Pitch Correction | Compressor | Reverb */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* 1. Real-Time Pitch Correction */}
        <div className="rounded-xl border border-[#232833] bg-[#0F1218] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              1. Live Pitch Correction
            </span>
            <button
              type="button"
              onClick={() => setPitchEnabled((prev) => !prev)}
              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                pitchEnabled ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-400'
              }`}
            >
              {pitchEnabled ? 'ON' : 'BYPASS'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Key Root</label>
              <select
                value={rootNoteIdx}
                onChange={(e) => setRootNoteIdx(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-white"
              >
                {NOTE_NAMES.map((n, idx) => (
                  <option key={n} value={idx}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Scale</label>
              <select
                value={scaleId}
                onChange={(e) =>
                  setScaleId(e.target.value as 'chromatic' | 'major' | 'minor' | 'pentatonic')
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-white"
              >
                <option value="minor">Minor</option>
                <option value="major">Major</option>
                <option value="pentatonic">Pentatonic</option>
                <option value="chromatic">Chromatic</option>
              </select>
            </div>
          </div>

          <div>
            <div className="flex justify-between text-[11px] text-slate-300 mb-1">
              <span>Correction Strength</span>
              <span className="font-mono text-amber-300">{Math.round(retuneStrength * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={retuneStrength}
              onChange={(e) => setRetuneStrength(Number(e.target.value))}
              className="w-full accent-amber-500"
            />
          </div>
        </div>

        {/* 2. Real-Time Dynamics Compressor */}
        <div className="rounded-xl border border-[#232833] bg-[#0F1218] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5" />
              2. Vocal Compressor
            </span>
            <span className="text-[10px] font-mono text-slate-400">4ms Atk</span>
          </div>

          <div>
            <div className="flex justify-between text-[11px] text-slate-300 mb-1">
              <span>Threshold</span>
              <span className="font-mono text-rose-300">{compThresholdDb} dB</span>
            </div>
            <input
              type="range"
              min={-50}
              max={0}
              step={1}
              value={compThresholdDb}
              onChange={(e) => setCompThresholdDb(Number(e.target.value))}
              className="w-full accent-rose-500"
            />
          </div>

          <div>
            <div className="flex justify-between text-[11px] text-slate-300 mb-1">
              <span>Compression Ratio</span>
              <span className="font-mono text-rose-300">{compRatio}:1</span>
            </div>
            <input
              type="range"
              min={1}
              max={20}
              step={0.5}
              value={compRatio}
              onChange={(e) => setCompRatio(Number(e.target.value))}
              className="w-full accent-rose-500"
            />
          </div>
        </div>

        {/* 3. Real-Time Convolver Reverb */}
        <div className="rounded-xl border border-[#232833] bg-[#0F1218] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5" />
              3. Stereo Space Reverb
            </span>
            <span className="text-[10px] font-mono text-slate-400">Convolver</span>
          </div>

          <div>
            <div className="flex justify-between text-[11px] text-slate-300 mb-1">
              <span>Wet Mix</span>
              <span className="font-mono text-cyan-300">{Math.round(reverbMix * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={0.85}
              step={0.02}
              value={reverbMix}
              onChange={(e) => setReverbMix(Number(e.target.value))}
              className="w-full accent-cyan-400"
            />
          </div>

          <div>
            <div className="flex justify-between text-[11px] text-slate-300 mb-1">
              <span>Room Decay</span>
              <span className="font-mono text-cyan-300">{reverbDecaySec.toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min={0.4}
              max={4.0}
              step={0.2}
              value={reverbDecaySec}
              onChange={(e) => setReverbDecaySec(Number(e.target.value))}
              className="w-full accent-cyan-400"
            />
          </div>
        </div>
      </div>

      {/* Recorded Take Output Bar */}
      {recordedTake && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-xs font-bold text-emerald-300">{recordedTake.label}</div>
            <div className="text-[11px] text-slate-300 font-mono">
              Duration: {recordedTake.buffer.duration.toFixed(2)}s · Ready for DAW Timeline
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={previewRecordedTake}
              className="px-3 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs font-semibold text-white flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5 text-emerald-400" />
              <span>Preview Take</span>
            </button>
            <button
              type="button"
              onClick={() => onSendTakeToTimeline(recordedTake)}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add to Lead Vocal Track</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
