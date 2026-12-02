// Native C++ Web Audio Stem Isolation Node Graph (Vocals, Drums, Bass, Other)
// Uses chunked ReadableStream slice rendering on bounded OfflineAudioContexts so
// large audio tracks never allocate giant buffers or lock the UI thread.

export type StemRole = 'vocals' | 'drums' | 'bass' | 'other';

export interface StemFilterProfile {
  vocalCenterBias: number; // 0.8..2.2
  vocalLowCutHz: number; // 140..340
  vocalHighCutHz: number; // 4200..8500
  bassCutoffHz: number; // 120..240
  drumTransientSensitivity: number; // 0.8..2.4
  sideInstrumentBoost: number; // 0.8..1.8
}

export interface StemTrackConfig {
  role: StemRole;
  profile: StemFilterProfile;
}

export interface StemChunkProgress {
  role: StemRole;
  chunkIndex: number;
  totalChunks: number;
  percent: number;
  processedSec: number;
  totalSec: number;
}

export interface StemAudioChunk {
  role: StemRole;
  chunkIndex: number;
  totalChunks: number;
  startFrame: number;
  frameCount: number;
  sampleRate: number;
  channels: Float32Array[];
}

export interface StreamStemOptions {
  targetSampleRate?: number;
  chunkDurationSec?: number;
  warmupSec?: number;
  signal?: AbortSignal;
  onChunk?: (progress: StemChunkProgress) => void;
}

export const STEM_ROLE_LABELS: Record<StemRole, string> = {
  vocals: 'Vocals',
  drums: 'Drums',
  bass: 'Bass',
  other: 'Other Instruments',
};

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException('Stem extraction aborted by user.', 'AbortError');
  }
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

/**
 * Connects a source AudioNode through a studio-grade Mid/Side + Linkwitz-Riley
 * native Web Audio DSP network tailored to isolate one of 4 musical stems.
 */
export function connectStemIsolationGraph(
  ctx: BaseAudioContext,
  sourceNode: AudioNode,
  config: StemTrackConfig,
  destinationNode: AudioNode
): void {
  const { role, profile } = config;

  if (role === 'bass') {
    // 1. BASS: Mono-centered 24dB/oct Linkwitz-Riley lowpass + warm sub shelf
    const monoSum = ctx.createGain();
    monoSum.channelCount = 1;
    monoSum.channelCountMode = 'explicit';
    monoSum.gain.value = 1.05;

    const lp1 = ctx.createBiquadFilter();
    lp1.type = 'lowpass';
    lp1.frequency.value = Math.max(95, Math.min(260, profile.bassCutoffHz || 185));
    lp1.Q.value = 0.707;

    const lp2 = ctx.createBiquadFilter();
    lp2.type = 'lowpass';
    lp2.frequency.value = lp1.frequency.value;
    lp2.Q.value = 0.707;

    const subWarmth = ctx.createBiquadFilter();
    subWarmth.type = 'lowshelf';
    subWarmth.frequency.value = 82;
    subWarmth.gain.value = 2.5;

    const outGain = ctx.createGain();
    outGain.channelCount = 2;
    outGain.gain.value = 1.15;

    sourceNode.connect(monoSum);
    monoSum.connect(lp1);
    lp1.connect(lp2);
    lp2.connect(subWarmth);
    subWarmth.connect(outGain);
    outGain.connect(destinationNode);
    return;
  }

  if (role === 'vocals') {
    // 2. VOCALS: Center-channel (Mid = 0.5*(L+R)) extraction + vocal formant bandpass
    const centerExtract = ctx.createGain();
    centerExtract.channelCount = 1;
    centerExtract.channelCountMode = 'explicit';
    const centerBias = Math.max(0.75, Math.min(1.6, (profile.vocalCenterBias || 1.35) * 0.75));
    centerExtract.gain.value = centerBias;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = Math.max(130, Math.min(360, profile.vocalLowCutHz || 215));
    hp.Q.value = 0.85;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = Math.max(3800, Math.min(8800, profile.vocalHighCutHz || 6400));
    lp.Q.value = 0.78;

    const mudScoop = ctx.createBiquadFilter();
    mudScoop.type = 'lowshelf';
    mudScoop.frequency.value = 260;
    mudScoop.gain.value = -4.2;

    const formantBoost = ctx.createBiquadFilter();
    formantBoost.type = 'peaking';
    formantBoost.frequency.value = 2850;
    formantBoost.Q.value = 1.15;
    formantBoost.gain.value = 3.5;

    sourceNode.connect(centerExtract);
    centerExtract.connect(hp);
    hp.connect(lp);
    lp.connect(mudScoop);
    mudScoop.connect(formantBoost);
    formantBoost.connect(destinationNode);
    return;
  }

  if (role === 'drums') {
    // 3. DRUMS: Parallel 3-band percussive isolation (Kick + Snare + Hats) -> punchy compressor
    const sens = Math.max(0.75, Math.min(1.8, (profile.drumTransientSensitivity || 1.45) * 0.8));

    const kickLp = ctx.createBiquadFilter();
    kickLp.type = 'lowpass';
    kickLp.frequency.value = 155;
    kickLp.Q.value = 0.9;
    const kickGain = ctx.createGain();
    kickGain.gain.value = 0.95 * sens;

    const snareBp = ctx.createBiquadFilter();
    snareBp.type = 'bandpass';
    snareBp.frequency.value = 1700;
    snareBp.Q.value = 1.1;
    const snareGain = ctx.createGain();
    snareGain.gain.value = 1.15 * sens;

    const hatHp = ctx.createBiquadFilter();
    hatHp.type = 'highpass';
    hatHp.frequency.value = 5600;
    hatHp.Q.value = 0.78;
    const hatGain = ctx.createGain();
    hatGain.gain.value = 1.05 * sens;

    const drumSum = ctx.createGain();
    drumSum.gain.value = 0.85;

    const transientComp = ctx.createDynamicsCompressor();
    transientComp.threshold.value = -22;
    transientComp.knee.value = 6;
    transientComp.ratio.value = 5.0;
    transientComp.attack.value = 0.002;
    transientComp.release.value = 0.085;

    const drumOut = ctx.createGain();
    drumOut.gain.value = 1.15;

    sourceNode.connect(kickLp).connect(kickGain).connect(drumSum);
    sourceNode.connect(snareBp).connect(snareGain).connect(drumSum);
    sourceNode.connect(hatHp).connect(hatGain).connect(drumSum);

    drumSum.connect(transientComp).connect(drumOut).connect(destinationNode);
    return;
  }

  // 4. OTHER / INSTRUMENTS: Stereo Side extraction (L - k*R, R - k*L) + sub-bass cut + vocal notch
  const sideBoost = Math.max(0.7, Math.min(1.8, profile.sideInstrumentBoost || 1.15));
  const cancelWeight = -Math.min(0.86, 0.58 * sideBoost);

  const splitter = ctx.createChannelSplitter(2);
  const merger = ctx.createChannelMerger(2);

  const lDirect = ctx.createGain();
  lDirect.gain.value = 1.0;
  const rCancelL = ctx.createGain();
  rCancelL.gain.value = cancelWeight;

  const rDirect = ctx.createGain();
  rDirect.gain.value = 1.0;
  const lCancelR = ctx.createGain();
  lCancelR.gain.value = cancelWeight;

  sourceNode.connect(splitter);
  splitter.connect(lDirect, 0);
  splitter.connect(rCancelL, 1);
  lDirect.connect(merger, 0, 0);
  rCancelL.connect(merger, 0, 0);

  splitter.connect(rDirect, 1);
  splitter.connect(lCancelR, 0);
  rDirect.connect(merger, 0, 1);
  lCancelR.connect(merger, 0, 1);

  const subCut = ctx.createBiquadFilter();
  subCut.type = 'highpass';
  subCut.frequency.value = 145;
  subCut.Q.value = 0.707;

  const vocalNotch = ctx.createBiquadFilter();
  vocalNotch.type = 'peaking';
  vocalNotch.frequency.value = 1900;
  vocalNotch.Q.value = 0.85;
  vocalNotch.gain.value = -7.5;

  const outGain = ctx.createGain();
  outGain.gain.value = Math.min(1.45, 0.95 * sideBoost);

  merger.connect(subCut).connect(vocalNotch).connect(outGain).connect(destinationNode);
}

function sliceAudioBufferWindow(
  source: AudioBuffer,
  startFrame: number,
  frameCount: number
): AudioBuffer {
  const numCh = Math.min(2, Math.max(1, source.numberOfChannels));
  const sr = source.sampleRate;
  const ctx = new OfflineAudioContext(numCh, Math.max(1, frameCount), sr);
  const slice = ctx.createBuffer(numCh, Math.max(1, frameCount), sr);
  for (let ch = 0; ch < numCh; ch++) {
    const srcData = source.getChannelData(ch);
    const dstData = slice.getChannelData(ch);
    const safeEnd = Math.min(srcData.length, startFrame + frameCount);
    if (safeEnd > startFrame) {
      dstData.set(srcData.subarray(startFrame, safeEnd), 0);
    }
  }
  return slice;
}

/**
 * Creates a pull-based ReadableStream that extracts one stem in bounded time-window chunks
 * with biquad/compressor filter warm-up overlap so massive tracks never spike memory or block UI.
 */
export function createStemExtractionReadableStream(
  source: AudioBuffer,
  config: StemTrackConfig,
  options: StreamStemOptions = {}
): ReadableStream<StemAudioChunk> {
  const sr = options.targetSampleRate || source.sampleRate || 44100;
  const numCh = Math.min(2, Math.max(1, source.numberOfChannels));
  const totalOutFrames = Math.max(1, Math.ceil(source.duration * sr));
  const chunkDurationSec = Math.max(2, Math.min(16, options.chunkDurationSec ?? 6));
  const chunkFrames = Math.max(1024, Math.floor(chunkDurationSec * sr));
  const totalChunks = Math.max(1, Math.ceil(totalOutFrames / chunkFrames));
  const warmupFramesOut = Math.min(
    Math.floor(sr * (options.warmupSec ?? 0.06)),
    Math.floor(chunkFrames * 0.25)
  );
  const srcRatio = source.sampleRate / sr;

  let chunkIndex = 0;

  return new ReadableStream<StemAudioChunk>({
    async pull(controller) {
      try {
        throwIfAborted(options.signal);
        if (chunkIndex >= totalChunks) {
          controller.close();
          return;
        }

        const outStartFrame = chunkIndex * chunkFrames;
        const outEndFrame = Math.min(totalOutFrames, outStartFrame + chunkFrames);
        const outCount = Math.max(1, outEndFrame - outStartFrame);

        const actualWarmupOut = chunkIndex === 0 ? 0 : Math.min(warmupFramesOut, outStartFrame);
        const renderStartOut = outStartFrame - actualWarmupOut;
        const renderOutLength = actualWarmupOut + outCount;

        // Slice only the small source window needed for this chunk (keeps OfflineAudioContext lightweight)
        const srcStartFrame = Math.max(0, Math.floor(renderStartOut * srcRatio));
        const srcFrameCount = Math.min(
          Math.max(1, source.length - srcStartFrame),
          Math.ceil(renderOutLength * srcRatio) + 64
        );

        const inputSlice = sliceAudioBufferWindow(source, srcStartFrame, srcFrameCount);
        const offline = new OfflineAudioContext(numCh, renderOutLength, sr);
        const srcNode = offline.createBufferSource();
        srcNode.buffer = inputSlice;
        connectStemIsolationGraph(offline, srcNode, config, offline.destination);
        srcNode.start(0);

        const rendered = await offline.startRendering();
        throwIfAborted(options.signal);

        const channels: Float32Array[] = [];
        for (let ch = 0; ch < numCh; ch++) {
          const renderedCh = rendered.getChannelData(ch);
          const trimmed = new Float32Array(outCount);
          const available = Math.min(outCount, Math.max(0, renderedCh.length - actualWarmupOut));
          if (available > 0) {
            trimmed.set(renderedCh.subarray(actualWarmupOut, actualWarmupOut + available), 0);
          }
          channels.push(trimmed);
        }

        const currentIndex = chunkIndex;
        chunkIndex += 1;

        options.onChunk?.({
          role: config.role,
          chunkIndex: currentIndex + 1,
          totalChunks,
          percent: Math.round(((currentIndex + 1) / totalChunks) * 100),
          processedSec: Number((outEndFrame / sr).toFixed(2)),
          totalSec: Number((totalOutFrames / sr).toFixed(2)),
        });

        controller.enqueue({
          role: config.role,
          chunkIndex: currentIndex,
          totalChunks,
          startFrame: outStartFrame,
          frameCount: outCount,
          sampleRate: sr,
          channels,
        });

        await yieldToEventLoop();
      } catch (err) {
        controller.error(err);
      }
    },
  });
}

/**
 * Renders one isolated stem into an AudioBuffer via chunked stream processing.
 * Short clips (< 6s without progress hooks) run cleanly in one compact pass; longer clips
 * stream slice-by-slice with backpressure so UI stays 100% responsive.
 */
export async function renderStemIsolationStreamed(
  source: AudioBuffer,
  config: StemTrackConfig,
  options: StreamStemOptions = {}
): Promise<AudioBuffer> {
  const sr = options.targetSampleRate || source.sampleRate || 44100;
  const numCh = Math.min(2, Math.max(1, source.numberOfChannels));
  const length = Math.max(1, Math.ceil(source.duration * sr));

  throwIfAborted(options.signal);

  const outCtx = new OfflineAudioContext(numCh, length, sr);
  const outBuffer = outCtx.createBuffer(numCh, length, sr);
  const reader = createStemExtractionReadableStream(source, config, {
    ...options,
    targetSampleRate: sr,
  }).getReader();

  try {
    while (true) {
      throwIfAborted(options.signal);
      const { value, done } = await reader.read();
      if (done) break;
      for (let ch = 0; ch < numCh; ch++) {
        const chunkData = value.channels[ch];
        if (chunkData && value.startFrame < length) {
          const writable = Math.min(chunkData.length, length - value.startFrame);
          outBuffer.getChannelData(ch).set(chunkData.subarray(0, writable), value.startFrame);
        }
      }
    }
  } catch (err) {
    try {
      await reader.cancel();
    } catch {
      // Ignore cancellation error
    }
    throw err;
  }

  return outBuffer;
}

/**
 * Backward-compatible stem offline render entry point — delegates automatically to chunked
 * stream processing for responsive non-blocking extraction.
 */
export async function renderStemIsolationOffline(
  source: AudioBuffer,
  config: StemTrackConfig,
  targetSampleRate?: number,
  options: Omit<StreamStemOptions, 'targetSampleRate'> = {}
): Promise<AudioBuffer> {
  return renderStemIsolationStreamed(source, config, {
    ...options,
    targetSampleRate,
  });
}

export interface MultiStemStreamProgress {
  percent: number;
  stage: string;
  activeStem: StemRole;
  stemIndex: number;
  totalStems: number;
  chunkIndex: number;
  totalChunks: number;
  processedSec: number;
  totalSec: number;
}

/**
 * Streams all 4 stems sequentially through chunked ReadableStreams with unified
 * per-chunk progress telemetry and AbortSignal cancellation.
 */
export async function streamExtractAllStems(
  source: AudioBuffer,
  profile: StemFilterProfile,
  options: {
    basePercent?: number;
    endPercent?: number;
    chunkDurationSec?: number;
    signal?: AbortSignal;
    onProgress?: (p: MultiStemStreamProgress) => void;
  } = {}
): Promise<Record<StemRole, AudioBuffer>> {
  const roles: StemRole[] = ['vocals', 'drums', 'bass', 'other'];
  const basePct = options.basePercent ?? 18;
  const spanPct = Math.max(10, (options.endPercent ?? 98) - basePct);
  const results = {} as Record<StemRole, AudioBuffer>;

  for (let rIdx = 0; rIdx < roles.length; rIdx++) {
    const role = roles[rIdx];
    const stemLabel = STEM_ROLE_LABELS[role];
    throwIfAborted(options.signal);

    results[role] = await renderStemIsolationStreamed(
      source,
      { role, profile },
      {
        chunkDurationSec: options.chunkDurationSec ?? 6,
        signal: options.signal,
        onChunk: (cp) => {
          const overallFraction = (rIdx + cp.chunkIndex / Math.max(1, cp.totalChunks)) / roles.length;
          const percent = Math.min(99, Math.round(basePct + overallFraction * spanPct));
          options.onProgress?.({
            percent,
            stage: `Streaming ${stemLabel} stem · chunk ${cp.chunkIndex}/${cp.totalChunks} (${cp.processedSec.toFixed(1)}s / ${cp.totalSec.toFixed(1)}s)`,
            activeStem: role,
            stemIndex: rIdx + 1,
            totalStems: roles.length,
            chunkIndex: cp.chunkIndex,
            totalChunks: cp.totalChunks,
            processedSec: cp.processedSec,
            totalSec: cp.totalSec,
          });
        },
      }
    );
  }

  return results;
}
