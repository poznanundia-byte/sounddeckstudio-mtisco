import { useCallback, useEffect, useRef, useState } from 'react';
import { X, Zap } from 'lucide-react';
import { getAudioContext, getStudioMasterNode } from '../../audio/studioAudio';
import {
  getOfflineAudioBlob,
  OFFLINE_LIBRARY_EVENT,
  readOfflineLibraryMetadata,
} from '../../audio/offlineLibraryDb';
import { generateReverbImpulseResponse } from '../../audio/effectRackNodes';
import {
  CLUB_CRATE_TRACKS,
  estimateAudioBpm,
  getCrossfaderGains,
  getReversedAudioBuffer,
  renderCrateTrackBuffer,
  SAMPLER_DROP_PADS,
  triggerSamplerDrop,
  type CrossfaderCurve,
  type DeckId,
  type DjCrateTrack,
  type SamplerDropId,
  type SideviewTabId,
  type VdjEffectId,
  type VdjEqMode,
  type VdjLayoutMode,
  type VdjMixerTab,
} from '../../audio/virtualDjEngine';
import { VdjTopHeaderBar } from '../dj/VdjTopHeaderBar';
import { VdjStackedWaveforms } from '../dj/VdjStackedWaveforms';
import { VdjDeckUnit, type VdjDeckModel } from '../dj/VdjDeckUnit';
import { VdjCenterMixer } from '../dj/VdjCenterMixer';
import { VdjBrowserAndSideview, type SidelistItem } from '../dj/VdjBrowserAndSideview';

interface VirtualDjTabProps {
  userRole?: string;
  userEmail?: string;
}

interface DeckAudioNodes {
  source: AudioBufferSourceNode;
  channelGain: GainNode;
  trimNode: GainNode;
  lowFilter: BiquadFilterNode;
  midFilter: BiquadFilterNode;
  highFilter: BiquadFilterNode;
  colorFilter: BiquadFilterNode;
  stemBassGain: GainNode;
  stemMidGain: GainNode;
  stemHighGain: GainNode;
  fxInputTap: GainNode;
  fxStemBassTap: GainNode;
  fxStemMidTap: GainNode;
  fxStemHighTap: GainNode;
  delayNode: DelayNode;
  delayFeedback: GainNode;
  delayWetGain: GainNode;
  flangerDelay: DelayNode;
  flangerLfo: OscillatorNode;
  flangerLfoGain: GainNode;
  flangerWetGain: GainNode;
  phaserFilter: BiquadFilterNode;
  phaserLfo: OscillatorNode;
  phaserLfoGain: GainNode;
  phaserWetGain: GainNode;
  shaperNode: WaveShaperNode;
  shaperWetGain: GainNode;
  reverbConvolver: ConvolverNode;
  reverbWetGain: GainNode;
  cueSendGain: GainNode;
  analyser: AnalyserNode;
  isReversedBuffer: boolean;
  bufferDuration: number;
}

interface DeckClockState {
  offsetSec: number;
  anchorCtxTime: number;
  isPlaying: boolean;
  rate: number;
  reverse: boolean;
  loopStartSec: number | null;
  loopEndSec: number | null;
  slipAnchorCtxTime: number | null;
  slipAnchorOffsetSec: number;
}

function makeDistortionCurve(amount = 40): Float32Array<ArrayBuffer> {
  const n = 256;
  const buf = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buf);
  const deg = Math.PI / 180;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
  }
  return curve;
}

function createInitialDeck(id: DeckId, track: DjCrateTrack): VdjDeckModel {
  const beatSec = 60 / Math.max(40, track.bpm);
  return {
    id,
    title: track.title,
    artist: track.artist,
    coverHue: track.coverHue,
    baseBpm: track.bpm,
    camelotKey: track.camelotKey,
    playing: false,
    pitchPct: 0,
    keyLock: true,
    keyShiftSemitones: 0,
    trimGain: 1.0,
    lowEq: 0,
    midEq: 0,
    highEq: 0,
    filterSweep: 0,
    cueMonitor: id === 'A',
    loopBeats: null,
    loopStartSec: null,
    loopSizeSelect: id === 'A' ? 8 : 16,
    vinylMode: true,
    slipMode: false,
    reverse: false,
    quantize: true,
    hotCues: [
      0,
      Number((beatSec * 4).toFixed(2)),
      Number((beatSec * 8).toFixed(2)),
      Number((beatSec * 16).toFixed(2)),
      null,
      null,
      null,
      null,
    ],
    stems: { vocals: 1, drums: 1, bass: 1, melody: 1 },
    fxName: id === 'A' ? 'BrakeStart' : 'Backspin',
    fxActive: false,
    fxStrength: 0.55,
    fxLength: 0.45,
    fxStemTargets: { vocals: true, instruments: true, drums: true },
    padPage: id === 'A' ? 'KEYCUE' : 'SLICER',
    buffer: null,
    scratching: false,
  };
}

function computeAnalyserRms(analyser: AnalyserNode | null, scratchBuf: Float32Array<ArrayBuffer>): number {
  if (!analyser) return 0;
  analyser.getFloatTimeDomainData(scratchBuf);
  let peak = 0;
  for (let i = 0; i < scratchBuf.length; i++) {
    const abs = Math.abs(scratchBuf[i]);
    if (abs > peak) peak = abs;
  }
  return Math.min(1, peak * 1.4);
}

export function VirtualDjTab({ userRole: _userRole, userEmail }: VirtualDjTabProps) {
  const [layoutMode, setLayoutMode] = useState<VdjLayoutMode>('PRO');
  const [mixerTab, setMixerTab] = useState<VdjMixerTab>('AUDIO');
  const [eqMode, setEqMode] = useState<VdjEqMode>('MODERN_STEMS');
  const [sandboxMode, setSandboxMode] = useState(false);
  const [quantizeGlobal, setQuantizeGlobal] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [libraryTracks, setLibraryTracks] = useState<DjCrateTrack[]>(CLUB_CRATE_TRACKS);
  const [deckA, setDeckA] = useState<VdjDeckModel>(() =>
    createInitialDeck('A', CLUB_CRATE_TRACKS[1])
  );
  const [deckB, setDeckB] = useState<VdjDeckModel>(() =>
    createInitialDeck('B', CLUB_CRATE_TRACKS[0])
  );
  const [loadedIdA, setLoadedIdA] = useState<string | null>(CLUB_CRATE_TRACKS[1].id);
  const [loadedIdB, setLoadedIdB] = useState<string | null>(CLUB_CRATE_TRACKS[0].id);

  // Mixer & Master Controls
  const [channelVolA, setChannelVolA] = useState(1.0);
  const [channelVolB, setChannelVolB] = useState(1.0);
  const [crossfader, setCrossfader] = useState(0.5);
  const [crossfaderCurve, setCrossfaderCurve] = useState<CrossfaderCurve>('blend');
  const [hamsterReverse, setHamsterReverse] = useState(false);
  const [masterVolume, setMasterVolume] = useState(0.88);
  const [headphoneVolume, setHeadphoneVolume] = useState(0.65);
  const [cueMix, setCueMix] = useState(0.35);
  const [samplerVolume, setSamplerVolume] = useState(0.85);
  const [mixFxLinked, setMixFxLinked] = useState(false);

  // Master Tab Microphone & Effects & Recording/Broadcast
  const [micEnabled, setMicEnabled] = useState(false);
  const [micVolume, setMicVolume] = useState(0.75);
  const [masterFxName, setMasterFxName] = useState<VdjEffectId>('Cut');
  const [masterFxEnabled, setMasterFxEnabled] = useState(false);
  const [recordingMix, setRecordingMix] = useState(false);
  const [broadcasting, setBroadcasting] = useState(false);
  const [recordedMixUrl, setRecordedMixUrl] = useState<string | null>(null);
  const [recordedMixFilename, setRecordedMixFilename] = useState('sounddeck-vdj-mix.webm');

  // Browser & Sideview
  const [sideviewTab, setSideviewTab] = useState<SideviewTabId>('Remixes');
  const [sidelist, setSidelist] = useState<SidelistItem[]>([
    { id: 'sl-init-1', track: CLUB_CRATE_TRACKS[2] },
    { id: 'sl-init-2', track: CLUB_CRATE_TRACKS[4] },
  ]);
  const [automixActive, setAutomixActive] = useState(false);
  const [automixBeats, setAutomixBeats] = useState<8 | 16>(16);
  const [automixBassSwap, setAutomixBassSwap] = useState(true);
  const [loadingTrackId, setLoadingTrackId] = useState<string | null>(null);
  const [auditioningTrackId, setAuditioningTrackId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Live meters & Beat Phases
  const [vuLevels, setVuLevels] = useState<{ a: number; b: number; master: number }>({
    a: 0,
    b: 0,
    master: 0,
  });
  const [beatPhases, setBeatPhases] = useState<{ a: number; b: number; activePosSec: number }>({
    a: 0,
    b: 0,
    activePosSec: 0,
  });

  // Web Audio & Clocks Refs
  const deckNodesRef = useRef<{ A: DeckAudioNodes | null; B: DeckAudioNodes | null }>({
    A: null,
    B: null,
  });
  const deckClocksRef = useRef<{ A: DeckClockState; B: DeckClockState }>({
    A: {
      offsetSec: 0,
      anchorCtxTime: 0,
      isPlaying: false,
      rate: 1,
      reverse: false,
      loopStartSec: null,
      loopEndSec: null,
      slipAnchorCtxTime: null,
      slipAnchorOffsetSec: 0,
    },
    B: {
      offsetSec: 0,
      anchorCtxTime: 0,
      isPlaying: false,
      rate: 1,
      reverse: false,
      loopStartSec: null,
      loopEndSec: null,
      slipAnchorCtxTime: null,
      slipAnchorOffsetSec: 0,
    },
  });

  const deckStateRef = useRef<{ A: VdjDeckModel; B: VdjDeckModel }>({ A: deckA, B: deckB });
  deckStateRef.current = { A: deckA, B: deckB };

  const masterBusRef = useRef<GainNode | null>(null);
  const masterAnalyserRef = useRef<AnalyserNode | null>(null);
  const masterFilterRef = useRef<BiquadFilterNode | null>(null);
  const cueBusGainRef = useRef<GainNode | null>(null);
  const masterToCueGainRef = useRef<GainNode | null>(null);
  const mixDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const mixRecorderRef = useRef<MediaRecorder | null>(null);
  const mixChunksRef = useRef<Blob[]>([]);

  const micStreamRef = useRef<MediaStream | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const micGainRef = useRef<GainNode | null>(null);

  const auditionSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const scratchRef = useRef<{ activeDeck: DeckId | null; startX: number; startY: number }>({
    activeDeck: null,
    startX: 0,
    startY: 0,
  });

  // Sync offline saved songs into DJ Browser live
  useEffect(() => {
    const syncOffline = () => {
      const saved = readOfflineLibraryMetadata();
      const mapped: DjCrateTrack[] = saved.map((s, idx) => ({
        id: `offline-${s.id}`,
        title: s.title,
        artist: s.artist || 'SoundDeck Artist',
        remix: (s.format || 'MP3').toUpperCase(),
        genre: s.genre || 'Saved Audio',
        bpm: 120,
        camelotKey: `${String(((idx + 5) % 12) + 1).padStart(2, '0')}A`,
        durationSec: s.durationSec || 180,
        year: 2026,
        album: s.album || 'Offline Vault',
        rating: 5,
        playCount: 1,
        firstSeen: 'Saved',
        lastPlay: '—',
        comment: 'Offline IndexedDB Library Song',
        folder: 'offline',
        offlineId: s.id,
        fallbackUrl: s.fullAudioUrl || s.previewUrl,
        coverHue: (idx * 55 + 140) % 360,
      }));
      setLibraryTracks((prev) => {
        const locals = prev.filter((p) => p.folder === 'local');
        return [...locals, ...mapped, ...CLUB_CRATE_TRACKS];
      });
    };
    syncOffline();
    window.addEventListener(OFFLINE_LIBRARY_EVENT, syncOffline);
    return () => window.removeEventListener(OFFLINE_LIBRARY_EVENT, syncOffline);
  }, []);

  const getDeckPositionSec = useCallback((id: DeckId): number => {
    const clock = deckClocksRef.current[id];
    const deck = deckStateRef.current[id];
    const dur = deck.buffer?.duration || 1;
    if (!clock.isPlaying) {
      return ((clock.offsetSec % dur) + dur) % dur;
    }
    const ctx = getAudioContext();
    const elapsed = Math.max(0, ctx.currentTime - clock.anchorCtxTime) * clock.rate;
    let pos = clock.reverse ? clock.offsetSec - elapsed : clock.offsetSec + elapsed;
    if (
      !clock.reverse &&
      clock.loopStartSec !== null &&
      clock.loopEndSec !== null &&
      clock.loopEndSec > clock.loopStartSec
    ) {
      const loopLen = clock.loopEndSec - clock.loopStartSec;
      if (pos >= clock.loopStartSec) {
        pos = clock.loopStartSec + ((pos - clock.loopStartSec) % loopLen);
      }
    }
    return ((pos % dur) + dur) % dur;
  }, []);

  const getSlipPositionSec = useCallback((id: DeckId): number | null => {
    const clock = deckClocksRef.current[id];
    const deck = deckStateRef.current[id];
    if (!deck.slipMode || clock.slipAnchorCtxTime === null || !deck.buffer) return null;
    const ctx = getAudioContext();
    const elapsed = Math.max(0, ctx.currentTime - clock.slipAnchorCtxTime) * clock.rate;
    const dur = deck.buffer.duration || 1;
    return ((clock.slipAnchorOffsetSec + elapsed) % dur + dur) % dur;
  }, []);

  const ensureMasterBus = useCallback(() => {
    const ctx = getAudioContext();
    if (!masterBusRef.current) {
      const bus = ctx.createGain();
      bus.gain.value = sandboxMode ? masterVolume * 0.25 : masterVolume;

      const masterFilter = ctx.createBiquadFilter();
      masterFilter.type = 'allpass';
      masterFilter.frequency.value = 1800;
      masterFilter.Q.value = 2.4;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;

      const studioMaster = getStudioMasterNode(ctx);
      const dest = ctx.createMediaStreamDestination();

      bus.connect(masterFilter).connect(analyser);
      analyser.connect(studioMaster);
      masterFilter.connect(dest);

      const cueBus = ctx.createGain();
      cueBus.gain.value = headphoneVolume * (1 - cueMix * 0.65);
      cueBus.connect(studioMaster);

      const masterToCue = ctx.createGain();
      masterToCue.gain.value = headphoneVolume * cueMix * 0.4;
      analyser.connect(masterToCue).connect(studioMaster);

      masterBusRef.current = bus;
      masterFilterRef.current = masterFilter;
      masterAnalyserRef.current = analyser;
      cueBusGainRef.current = cueBus;
      masterToCueGainRef.current = masterToCue;
      mixDestRef.current = dest;
    } else {
      const now = ctx.currentTime;
      const effMaster = sandboxMode ? masterVolume * 0.25 : masterVolume;
      masterBusRef.current.gain.setTargetAtTime(effMaster, now, 0.02);
      cueBusGainRef.current?.gain.setTargetAtTime(headphoneVolume * (1 - cueMix * 0.65), now, 0.02);
      masterToCueGainRef.current?.gain.setTargetAtTime(headphoneVolume * cueMix * 0.4, now, 0.02);
    }
    return {
      ctx,
      bus: masterBusRef.current!,
      cueBus: cueBusGainRef.current!,
      dest: mixDestRef.current!,
    };
  }, [masterVolume, headphoneVolume, cueMix, sandboxMode]);

  const stopDeck = useCallback(
    (id: DeckId, preservePosition = true) => {
      const currentPos = preservePosition ? getDeckPositionSec(id) : 0;
      const existing = deckNodesRef.current[id];
      if (existing) {
        try {
          existing.source.stop();
          existing.flangerLfo.stop();
          existing.phaserLfo.stop();
        } catch {
          // ignored
        }
        deckNodesRef.current[id] = null;
      }
      const clock = deckClocksRef.current[id];
      clock.offsetSec = currentPos;
      clock.isPlaying = false;
      clock.slipAnchorCtxTime = null;

      const setter = id === 'A' ? setDeckA : setDeckB;
      setter((d) => ({ ...d, playing: false, scratching: false }));
    },
    [getDeckPositionSec]
  );

  const startDeck = useCallback(
    (deck: VdjDeckModel, overrideOffsetSec?: number, overrideReverse?: boolean) => {
      if (!deck.buffer) return;
      const existingPos = getDeckPositionSec(deck.id);
      const startFrom = overrideOffsetSec !== undefined ? overrideOffsetSec : existingPos;
      const useReverse = overrideReverse !== undefined ? overrideReverse : deck.reverse;

      const existing = deckNodesRef.current[deck.id];
      if (existing) {
        try {
          existing.source.stop();
          existing.flangerLfo.stop();
          existing.phaserLfo.stop();
        } catch {
          // ignored
        }
        deckNodesRef.current[deck.id] = null;
      }

      const { ctx, bus, cueBus } = ensureMasterBus();
      const bufferToPlay = useReverse
        ? getReversedAudioBuffer(ctx, deck.buffer)
        : deck.buffer;

      const src = ctx.createBufferSource();
      src.buffer = bufferToPlay;
      src.loop = true;

      const rate = Math.max(0.25, 1 + deck.pitchPct / 100);
      src.playbackRate.value = rate;

      const dur = deck.buffer.duration;
      const clampedStart = ((startFrom % dur) + dur) % dur;

      let loopStartBound: number | null = null;
      let loopEndBound: number | null = null;
      if (!useReverse && deck.loopBeats && deck.loopBeats > 0) {
        const beatDur = 60 / Math.max(40, deck.baseBpm);
        const loopDur = Math.max(0.08, beatDur * deck.loopBeats);
        const lStart = deck.loopStartSec !== null ? deck.loopStartSec : clampedStart;
        const lEnd = Math.min(dur, lStart + loopDur);
        if (lEnd > lStart + 0.04) {
          src.loopStart = lStart;
          src.loopEnd = lEnd;
          loopStartBound = lStart;
          loopEndBound = lEnd;
        }
      }

      const trimNode = ctx.createGain();
      trimNode.gain.value = deck.trimGain;

      const lowFilter = ctx.createBiquadFilter();
      lowFilter.type = 'lowshelf';
      lowFilter.frequency.value = 220;
      lowFilter.gain.value = deck.lowEq;

      const midFilter = ctx.createBiquadFilter();
      midFilter.type = 'peaking';
      midFilter.frequency.value = 1150;
      midFilter.Q.value = 1.1;
      midFilter.gain.value = deck.midEq;

      const highFilter = ctx.createBiquadFilter();
      highFilter.type = 'highshelf';
      highFilter.frequency.value = 3800;
      highFilter.gain.value = deck.highEq;

      const colorFilter = ctx.createBiquadFilter();
      colorFilter.type = 'allpass';

      // 4-Stem Crossover Isolation
      const stemLP = ctx.createBiquadFilter();
      stemLP.type = 'lowpass';
      stemLP.frequency.value = 230;
      const stemBassGain = ctx.createGain();
      stemBassGain.gain.value = deck.stems.bass * 0.95 + deck.stems.drums * 0.35;

      const stemBP = ctx.createBiquadFilter();
      stemBP.type = 'bandpass';
      stemBP.frequency.value = 1250;
      stemBP.Q.value = 0.75;
      const stemMidGain = ctx.createGain();
      stemMidGain.gain.value = deck.stems.vocals * 0.75 + deck.stems.melody * 0.75;

      const stemHP = ctx.createBiquadFilter();
      stemHP.type = 'highpass';
      stemHP.frequency.value = 3400;
      const stemHighGain = ctx.createGain();
      stemHighGain.gain.value = deck.stems.drums * 0.75 + deck.stems.vocals * 0.45;

      // Stem-Targeted FX Send Bus (Apply FX specifically to Vocals / Instruments / Drums)
      const fxInputTap = ctx.createGain();
      const fxStemBassTap = ctx.createGain();
      fxStemBassTap.gain.value = deck.fxStemTargets.drums ? 1 : 0;
      const fxStemMidTap = ctx.createGain();
      fxStemMidTap.gain.value =
        deck.fxStemTargets.vocals || deck.fxStemTargets.instruments ? 1 : 0;
      const fxStemHighTap = ctx.createGain();
      fxStemHighTap.gain.value =
        deck.fxStemTargets.drums || deck.fxStemTargets.vocals ? 1 : 0;

      const effCf = hamsterReverse ? 1 - crossfader : crossfader;
      const { gainA, gainB } = getCrossfaderGains(effCf, crossfaderCurve);
      const chanVol = deck.id === 'A' ? channelVolA : channelVolB;
      const channelGain = ctx.createGain();
      channelGain.gain.value = (deck.id === 'A' ? gainA : gainB) * chanVol;

      // Tempo Echo / Echo Out
      const delayNode = ctx.createDelay(2.0);
      delayNode.delayTime.value = (60 / Math.max(40, deck.baseBpm)) * (0.25 + deck.fxLength * 0.75);
      const delayFeedback = ctx.createGain();
      delayFeedback.gain.value = 0.25 + deck.fxStrength * 0.48;
      const delayWetGain = ctx.createGain();
      delayWetGain.gain.value = 0;
      delayNode.connect(delayFeedback);
      delayFeedback.connect(delayNode);

      // LFO Flanger
      const flangerDelay = ctx.createDelay(0.05);
      flangerDelay.delayTime.value = 0.005;
      const flangerLfo = ctx.createOscillator();
      flangerLfo.type = 'sine';
      flangerLfo.frequency.value = 0.4 + deck.fxLength * 3.6;
      const flangerLfoGain = ctx.createGain();
      flangerLfoGain.gain.value = 0.003;
      flangerLfo.connect(flangerLfoGain).connect(flangerDelay.delayTime);
      flangerLfo.start();
      const flangerWetGain = ctx.createGain();
      flangerWetGain.gain.value = 0;

      // LFO Phaser
      const phaserFilter = ctx.createBiquadFilter();
      phaserFilter.type = 'allpass';
      phaserFilter.frequency.value = 900;
      phaserFilter.Q.value = 3.5;
      const phaserLfo = ctx.createOscillator();
      phaserLfo.type = 'sine';
      phaserLfo.frequency.value = 0.8 + deck.fxLength * 3;
      const phaserLfoGain = ctx.createGain();
      phaserLfoGain.gain.value = 650;
      phaserLfo.connect(phaserLfoGain).connect(phaserFilter.frequency);
      phaserLfo.start();
      const phaserWetGain = ctx.createGain();
      phaserWetGain.gain.value = 0;

      // Distortion Waveshaper
      const shaperNode = ctx.createWaveShaper();
      shaperNode.curve = makeDistortionCurve(55);
      const shaperWetGain = ctx.createGain();
      shaperWetGain.gain.value = 0;

      // Convolution Reverb
      const reverbConvolver = ctx.createConvolver();
      reverbConvolver.buffer = generateReverbImpulseResponse(ctx, 2.0, 5200);
      const reverbWetGain = ctx.createGain();
      reverbWetGain.gain.value = 0;

      const cueSendGain = ctx.createGain();
      cueSendGain.gain.value = deck.cueMonitor ? 0.72 : 0;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;

      src.connect(trimNode);
      trimNode.connect(lowFilter);
      lowFilter.connect(midFilter);
      midFilter.connect(highFilter);
      highFilter.connect(colorFilter);

      // Dry stem paths -> Analyser
      const bassOut = colorFilter.connect(stemLP).connect(stemBassGain);
      const midOut = colorFilter.connect(stemBP).connect(stemMidGain);
      const highOut = colorFilter.connect(stemHP).connect(stemHighGain);
      bassOut.connect(analyser);
      midOut.connect(analyser);
      highOut.connect(analyser);

      // Stem-selective FX Tap -> Wet Effect processors -> Channel Gain
      bassOut.connect(fxStemBassTap).connect(fxInputTap);
      midOut.connect(fxStemMidTap).connect(fxInputTap);
      highOut.connect(fxStemHighTap).connect(fxInputTap);

      fxInputTap.connect(delayNode).connect(delayWetGain).connect(channelGain);
      fxInputTap.connect(flangerDelay).connect(flangerWetGain).connect(channelGain);
      fxInputTap.connect(phaserFilter).connect(phaserWetGain).connect(channelGain);
      fxInputTap.connect(shaperNode).connect(shaperWetGain).connect(channelGain);
      fxInputTap.connect(reverbConvolver).connect(reverbWetGain).connect(channelGain);

      analyser.connect(cueSendGain).connect(cueBus);
      analyser.connect(channelGain);
      channelGain.connect(bus);

      const sourceOffset = useReverse
        ? Math.max(0, Math.min(dur - 0.01, dur - clampedStart))
        : clampedStart;
      src.start(ctx.currentTime, sourceOffset);

      const clock = deckClocksRef.current[deck.id];
      clock.offsetSec = clampedStart;
      clock.anchorCtxTime = ctx.currentTime;
      clock.isPlaying = true;
      clock.rate = rate;
      clock.reverse = useReverse;
      clock.loopStartSec = loopStartBound;
      clock.loopEndSec = loopEndBound;
      if (deck.slipMode && clock.slipAnchorCtxTime === null) {
        clock.slipAnchorCtxTime = ctx.currentTime;
        clock.slipAnchorOffsetSec = clampedStart;
      }

      deckNodesRef.current[deck.id] = {
        source: src,
        channelGain,
        trimNode,
        lowFilter,
        midFilter,
        highFilter,
        colorFilter,
        stemBassGain,
        stemMidGain,
        stemHighGain,
        fxInputTap,
        fxStemBassTap,
        fxStemMidTap,
        fxStemHighTap,
        delayNode,
        delayFeedback,
        delayWetGain,
        flangerDelay,
        flangerLfo,
        flangerLfoGain,
        flangerWetGain,
        phaserFilter,
        phaserLfo,
        phaserLfoGain,
        phaserWetGain,
        shaperNode,
        shaperWetGain,
        reverbConvolver,
        reverbWetGain,
        cueSendGain,
        analyser,
        isReversedBuffer: useReverse,
        bufferDuration: dur,
      };

      const setter = deck.id === 'A' ? setDeckA : setDeckB;
      setter((d) => ({ ...d, playing: true }));
    },
    [
      channelVolA,
      channelVolB,
      crossfader,
      crossfaderCurve,
      ensureMasterBus,
      getDeckPositionSec,
      hamsterReverse,
    ]
  );

  const seekDeckTo = useCallback(
    (id: DeckId, targetSec: number) => {
      const deck = deckStateRef.current[id];
      if (!deck.buffer) return;
      const dur = deck.buffer.duration;
      const clamped = ((targetSec % dur) + dur) % dur;
      if (deck.playing) {
        startDeck(deck, clamped);
      } else {
        deckClocksRef.current[id].offsetSec = clamped;
      }
    },
    [startDeck]
  );

  // Initial preload of Deck A & Deck B tracks
  useEffect(() => {
    let mounted = true;
    Promise.all([
      renderCrateTrackBuffer(CLUB_CRATE_TRACKS[1]),
      renderCrateTrackBuffer(CLUB_CRATE_TRACKS[0]),
    ]).then(([bufA, bufB]) => {
      if (!mounted) return;
      setDeckA((d) => (d.buffer ? d : { ...d, buffer: bufA }));
      setDeckB((d) => (d.buffer ? d : { ...d, buffer: bufB }));
    });
    return () => {
      mounted = false;
      stopDeck('A', false);
      stopDeck('B', false);
      try {
        auditionSourceRef.current?.stop();
      } catch {
        // ignored
      }
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      masterBusRef.current = null;
    };
  }, [stopDeck]);

  // Live DSP Sync Effect
  useEffect(() => {
    ensureMasterBus();
    const effCf = hamsterReverse ? 1 - crossfader : crossfader;
    const { gainA, gainB } = getCrossfaderGains(effCf, crossfaderCurve);
    const ctx = getAudioContext();
    const now = ctx.currentTime;

    const applyDeckDsp = (deck: VdjDeckModel, xfGain: number, chanVol: number) => {
      const nodes = deckNodesRef.current[deck.id];
      if (!nodes) return;

      const baseRate = deck.fxActive && deck.fxName === 'Scale Down'
        ? Math.max(0.45, 1 + deck.pitchPct / 100 - deck.fxStrength * 0.35)
        : Math.max(0.25, 1 + deck.pitchPct / 100);
      const rate = deck.scratching ? 0 : baseRate;

      nodes.source.playbackRate.setTargetAtTime(rate, now, 0.015);
      deckClocksRef.current[deck.id].rate = rate;

      // Apply channel fader + crossfader (+ Cut stutter gate when Cut effect active)
      const cutGate = deck.fxActive && deck.fxName === 'Cut' && (Math.floor(now * (4 + deck.fxLength * 8)) % 2 === 1) ? 0.12 : 1;
      nodes.channelGain.gain.setTargetAtTime(xfGain * chanVol * cutGate, now, 0.015);
      nodes.trimNode.gain.setTargetAtTime(deck.trimGain, now, 0.015);
      nodes.lowFilter.gain.setTargetAtTime(deck.lowEq, now, 0.015);
      nodes.midFilter.gain.setTargetAtTime(deck.midEq, now, 0.015);
      nodes.highFilter.gain.setTargetAtTime(deck.highEq, now, 0.015);
      nodes.cueSendGain.gain.setTargetAtTime(deck.cueMonitor ? 0.72 : 0, now, 0.02);

      // Stems Crossover
      nodes.stemBassGain.gain.setTargetAtTime(
        deck.stems.bass * 0.95 + deck.stems.drums * 0.35,
        now,
        0.02
      );
      nodes.stemMidGain.gain.setTargetAtTime(
        deck.stems.vocals * 0.75 + deck.stems.melody * 0.75,
        now,
        0.02
      );
      nodes.stemHighGain.gain.setTargetAtTime(
        deck.stems.drums * 0.75 + deck.stems.vocals * 0.45,
        now,
        0.02
      );

      // Stem FX Targets
      nodes.fxStemBassTap.gain.setTargetAtTime(deck.fxStemTargets.drums ? 1 : 0, now, 0.02);
      nodes.fxStemMidTap.gain.setTargetAtTime(
        deck.fxStemTargets.vocals || deck.fxStemTargets.instruments ? 1 : 0,
        now,
        0.02
      );
      nodes.fxStemHighTap.gain.setTargetAtTime(
        deck.fxStemTargets.drums || deck.fxStemTargets.vocals ? 1 : 0,
        now,
        0.02
      );

      // Mix FX Link Sweep if enabled
      const linkedSweep = mixFxLinked ? (effCf - 0.5) * (deck.id === 'A' ? 1.2 : -1.2) : 0;
      const combinedFilter = Math.max(-1, Math.min(1, deck.filterSweep + linkedSweep));

      if (deck.fxActive && deck.fxName === 'Filter') {
        const cutoff = Math.max(120, Math.min(14000, 220 * Math.pow(60, deck.fxLength)));
        nodes.colorFilter.type = deck.fxLength < 0.5 ? 'lowpass' : 'highpass';
        nodes.colorFilter.frequency.setTargetAtTime(cutoff, now, 0.02);
        nodes.colorFilter.Q.setTargetAtTime(2 + deck.fxStrength * 8, now, 0.02);
      } else if (Math.abs(combinedFilter) < 0.04) {
        nodes.colorFilter.type = 'allpass';
      } else if (combinedFilter < 0) {
        nodes.colorFilter.type = 'lowpass';
        const freq = 140 + (1 + combinedFilter) * 14500;
        nodes.colorFilter.frequency.setTargetAtTime(Math.max(90, freq), now, 0.02);
        nodes.colorFilter.Q.setTargetAtTime(2.8, now, 0.02);
      } else {
        nodes.colorFilter.type = 'highpass';
        const freq = 60 + combinedFilter * 5200;
        nodes.colorFilter.frequency.setTargetAtTime(freq, now, 0.02);
        nodes.colorFilter.Q.setTargetAtTime(2.8, now, 0.02);
      }

      // Deck FX Routing (Echo, Echo Out, Flanger, Phaser, Distortion, Reverb)
      const beatSec = 60 / Math.max(40, deck.baseBpm * baseRate);
      const echoActive = deck.fxActive && (deck.fxName === 'Echo' || deck.fxName === 'Echo Out');
      nodes.delayNode.delayTime.setTargetAtTime(beatSec * (0.25 + deck.fxLength * 0.75), now, 0.02);
      nodes.delayFeedback.gain.setTargetAtTime(0.25 + deck.fxStrength * 0.52, now, 0.02);
      nodes.delayWetGain.gain.setTargetAtTime(echoActive ? deck.fxStrength * 0.85 : 0, now, 0.03);

      const flangerActive = deck.fxActive && deck.fxName === 'Flanger';
      nodes.flangerLfo.frequency.setTargetAtTime(0.3 + deck.fxLength * 4.5, now, 0.02);
      nodes.flangerWetGain.gain.setTargetAtTime(flangerActive ? deck.fxStrength * 0.75 : 0, now, 0.03);

      const phaserActive = deck.fxActive && deck.fxName === 'Phaser';
      nodes.phaserLfo.frequency.setTargetAtTime(0.4 + deck.fxLength * 4, now, 0.02);
      nodes.phaserWetGain.gain.setTargetAtTime(phaserActive ? deck.fxStrength * 0.7 : 0, now, 0.03);

      const distActive = deck.fxActive && deck.fxName === 'Distortion';
      nodes.shaperWetGain.gain.setTargetAtTime(distActive ? deck.fxStrength * 0.65 : 0, now, 0.03);

      const revActive = deck.fxActive && deck.fxName === 'Reverb';
      nodes.reverbWetGain.gain.setTargetAtTime(revActive ? deck.fxStrength * 0.8 : 0, now, 0.03);
    };

    applyDeckDsp(deckA, gainA, channelVolA);
    applyDeckDsp(deckB, gainB, channelVolB);

    // Master Filter / Effect
    if (masterFilterRef.current) {
      if (masterFxEnabled && masterFxName === 'Filter') {
        masterFilterRef.current.type = 'lowpass';
        masterFilterRef.current.frequency.setTargetAtTime(1100, now, 0.03);
      } else if (masterFxEnabled && masterFxName === 'Reverb') {
        masterFilterRef.current.type = 'highshelf';
        masterFilterRef.current.frequency.setTargetAtTime(3200, now, 0.03);
        masterFilterRef.current.gain.setTargetAtTime(4, now, 0.03);
      } else {
        masterFilterRef.current.type = 'allpass';
      }
    }

    if (micGainRef.current) {
      micGainRef.current.gain.setTargetAtTime(micEnabled ? micVolume : 0, now, 0.02);
    }
  }, [
    deckA,
    deckB,
    channelVolA,
    channelVolB,
    crossfader,
    crossfaderCurve,
    hamsterReverse,
    mixFxLinked,
    masterFxEnabled,
    masterFxName,
    micEnabled,
    micVolume,
    ensureMasterBus,
  ]);

  // Live VU Meters & Beat Phase Tracker
  useEffect(() => {
    let rafId = 0;
    let frame = 0;
    const scratchBuf = new Float32Array(new ArrayBuffer(256 * 4));

    const tick = () => {
      frame++;
      if (frame % 2 === 0) {
        const a = computeAnalyserRms(deckNodesRef.current.A?.analyser || null, scratchBuf);
        const b = computeAnalyserRms(deckNodesRef.current.B?.analyser || null, scratchBuf);
        const m = computeAnalyserRms(masterAnalyserRef.current, scratchBuf);
        setVuLevels((prev) =>
          Math.abs(prev.a - a) > 0.02 || Math.abs(prev.b - b) > 0.02 || Math.abs(prev.master - m) > 0.02
            ? { a, b, master: m }
            : prev
        );

        const posA = getDeckPositionSec('A');
        const posB = getDeckPositionSec('B');
        const bpmA = deckStateRef.current.A.baseBpm * (1 + deckStateRef.current.A.pitchPct / 100);
        const bpmB = deckStateRef.current.B.baseBpm * (1 + deckStateRef.current.B.pitchPct / 100);
        const pA = Math.floor(posA / (60 / Math.max(40, bpmA))) % 4;
        const pB = Math.floor(posB / (60 / Math.max(40, bpmB))) % 4;
        const activePos = deckStateRef.current.A.playing ? posA : posB;

        setBeatPhases((prev) =>
          prev.a !== pA || prev.b !== pB || Math.abs(prev.activePosSec - activePos) > 0.2
            ? { a: pA, b: pB, activePosSec: activePos }
            : prev
        );
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [getDeckPositionSec]);

  // Vinyl Scratch Drag Handlers
  const handleScratchStart = (deckId: DeckId, e: React.MouseEvent | React.TouchEvent) => {
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    scratchRef.current = { activeDeck: deckId, startX: clientX, startY: clientY };
    const deck = deckStateRef.current[deckId];
    const setter = deckId === 'A' ? setDeckA : setDeckB;
    if (!deck.playing && deck.buffer) {
      startDeck(deck);
    }
    setter((d) => ({ ...d, scratching: true }));
  };

  const handleScratchMove = useCallback((e: MouseEvent | TouchEvent) => {
    const { activeDeck, startX, startY } = scratchRef.current;
    if (!activeDeck) return;
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    const delta = (clientX - startX - (clientY - startY)) * 0.045;
    const clampedRate = Math.max(0.1, Math.min(3.8, 1 + delta));
    const nodes = deckNodesRef.current[activeDeck];
    if (nodes) {
      try {
        nodes.source.playbackRate.value = clampedRate;
      } catch {
        // ignored
      }
    }
  }, []);

  const handleScratchEnd = useCallback(() => {
    const { activeDeck } = scratchRef.current;
    if (!activeDeck) return;
    scratchRef.current.activeDeck = null;

    const deck = deckStateRef.current[activeDeck];
    const setter = activeDeck === 'A' ? setDeckA : setDeckB;
    setter((d) => ({ ...d, scratching: false }));

    const slipPos = getSlipPositionSec(activeDeck);
    if (deck.slipMode && slipPos !== null) {
      startDeck(deck, slipPos);
    } else {
      const nodes = deckNodesRef.current[activeDeck];
      if (nodes) {
        nodes.source.playbackRate.setTargetAtTime(
          Math.max(0.25, 1 + deck.pitchPct / 100),
          getAudioContext().currentTime,
          0.02
        );
      }
    }
  }, [getSlipPositionSec, startDeck]);

  useEffect(() => {
    window.addEventListener('mousemove', handleScratchMove);
    window.addEventListener('mouseup', handleScratchEnd);
    window.addEventListener('touchmove', handleScratchMove);
    window.addEventListener('touchend', handleScratchEnd);
    return () => {
      window.removeEventListener('mousemove', handleScratchMove);
      window.removeEventListener('mouseup', handleScratchEnd);
      window.removeEventListener('touchmove', handleScratchMove);
      window.removeEventListener('touchend', handleScratchEnd);
    };
  }, [handleScratchMove, handleScratchEnd]);

  // Sampler Drop Trigger
  const handleTriggerSampler = useCallback(
    (dropId: SamplerDropId) => {
      const { ctx, bus } = ensureMasterBus();
      triggerSamplerDrop(ctx, bus, dropId, samplerVolume);
    },
    [ensureMasterBus, samplerVolume]
  );

  // Sampler keyboard hotkeys (safe: ignored when typing inside input/textarea/select)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const keyUpper = e.key.toUpperCase();
      const pad = SAMPLER_DROP_PADS.find((p) => p.hotkey === keyUpper);
      if (pad) {
        handleTriggerSampler(pad.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleTriggerSampler]);

  // Vinyl Motor Brake & Backspin
  const handleVinylBrake = (id: DeckId) => {
    const deck = deckStateRef.current[id];
    const nodes = deckNodesRef.current[id];
    if (!deck.playing || !nodes) return;
    const ctx = getAudioContext();
    const now = ctx.currentTime;
    nodes.source.playbackRate.cancelScheduledValues(now);
    nodes.source.playbackRate.setValueAtTime(nodes.source.playbackRate.value, now);
    nodes.source.playbackRate.exponentialRampToValueAtTime(0.02, now + 0.72);
    setStatusMsg(`Deck ${id} BrakeStart Motor engaged.`);
    window.setTimeout(() => stopDeck(id, true), 740);
  };

  const handleBackspin = (id: DeckId) => {
    const deck = deckStateRef.current[id];
    if (!deck.buffer) return;
    const pos = getDeckPositionSec(id);
    startDeck(deck, pos, true);
    const nodes = deckNodesRef.current[id];
    if (nodes) {
      const ctx = getAudioContext();
      const now = ctx.currentTime;
      nodes.source.playbackRate.setValueAtTime(3.0, now);
      nodes.source.playbackRate.exponentialRampToValueAtTime(0.15, now + 0.55);
    }
    setStatusMsg(`Deck ${id} Turntable Backspin engaged!`);
    window.setTimeout(() => {
      const slipResume = getSlipPositionSec(id);
      if (deck.slipMode && slipResume !== null) {
        startDeck(deckStateRef.current[id], slipResume, false);
      } else {
        stopDeck(id, true);
      }
    }, 560);
  };

  // Sync & Phase Alignment
  const handleSyncDeck = (targetId: DeckId) => {
    const target = targetId === 'A' ? deckA : deckB;
    const source = targetId === 'A' ? deckB : deckA;
    const sourceLiveBpm = source.baseBpm * (1 + source.pitchPct / 100);
    const requiredPitchPct = (sourceLiveBpm / target.baseBpm - 1) * 100;
    const clamped = Math.max(-16, Math.min(16, Number(requiredPitchPct.toFixed(1))));
    const setter = targetId === 'A' ? setDeckA : setDeckB;
    setter((d) => ({ ...d, pitchPct: clamped }));
    setStatusMsg(
      `Deck ${targetId} synced to ${sourceLiveBpm.toFixed(2)} BPM (${source.camelotKey} → ${target.camelotKey}).`
    );
  };

  const handlePhaseAlign = (targetId: DeckId) => {
    const masterId: DeckId = targetId === 'A' ? 'B' : 'A';
    const masterDeck = deckStateRef.current[masterId];
    const targetDeck = deckStateRef.current[targetId];
    const masterLiveBpm = masterDeck.baseBpm * (1 + masterDeck.pitchPct / 100);
    const beatDur = 60 / Math.max(40, masterLiveBpm);
    const masterPhase = getDeckPositionSec(masterId) % beatDur;
    const targetPos = getDeckPositionSec(targetId);
    const alignedPos = Math.floor(targetPos / beatDur) * beatDur + masterPhase;

    const requiredPitchPct = (masterLiveBpm / targetDeck.baseBpm - 1) * 100;
    const clampedPitch = Math.max(-16, Math.min(16, Number(requiredPitchPct.toFixed(1))));
    const setter = targetId === 'A' ? setDeckA : setDeckB;
    setter((d) => ({ ...d, pitchPct: clampedPitch }));
    seekDeckTo(targetId, alignedPos);
    setStatusMsg(`Deck ${targetId} beatgrid phase-locked.`);
  };

  // Loop Controls
  const handleToggleLoopBeats = (deckId: DeckId, beats: number) => {
    const deck = deckStateRef.current[deckId];
    const setter = deckId === 'A' ? setDeckA : setDeckB;
    const pos = getDeckPositionSec(deckId);
    const turningOff = deck.loopBeats === beats;
    const nextDeck: VdjDeckModel = {
      ...deck,
      loopBeats: turningOff ? null : beats,
      loopStartSec: turningOff ? null : pos,
      loopSizeSelect: beats,
    };
    setter(nextDeck);
    if (nextDeck.playing) startDeck(nextDeck, pos);
  };

  const handleSetLoopIn = (deckId: DeckId) => {
    const pos = getDeckPositionSec(deckId);
    const setter = deckId === 'A' ? setDeckA : setDeckB;
    setter((d) => ({ ...d, loopStartSec: pos }));
    setStatusMsg(`Deck ${deckId} Loop IN point set at ${pos.toFixed(2)}s.`);
  };

  const handleSetLoopOut = (deckId: DeckId) => {
    const deck = deckStateRef.current[deckId];
    const pos = getDeckPositionSec(deckId);
    const start = deck.loopStartSec ?? Math.max(0, pos - 2);
    const beatDur = 60 / Math.max(40, deck.baseBpm);
    const beats = Math.max(0.25, Math.round((pos - start) / beatDur));
    const setter = deckId === 'A' ? setDeckA : setDeckB;
    const nextDeck: VdjDeckModel = {
      ...deck,
      loopStartSec: start,
      loopBeats: beats,
      loopSizeSelect: beats,
    };
    setter(nextDeck);
    if (nextDeck.playing) startDeck(nextDeck, start);
  };

  // Load Crate Track onto Deck (with optional Stem Remix preset!)
  const handleLoadTrackToDeck = async (
    deckId: DeckId,
    track: DjCrateTrack,
    stemVariant: 'full' | 'acapella' | 'instrumental' | 'drums_bass' = 'full'
  ) => {
    setLoadingTrackId(track.id);
    try {
      const ctx = getAudioContext();
      let decoded: AudioBuffer | null = track.localBuffer || null;
      let detectedBpm = track.bpm;

      if (!decoded) {
        if (originOrOfflineCheck(track) && track.offlineId) {
          const blob = await getOfflineAudioBlob(track.offlineId);
          if (blob) {
            decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
            detectedBpm = estimateAudioBpm(decoded, track.bpm);
          } else if (track.fallbackUrl) {
            const res = await fetch(track.fallbackUrl);
            if (res.ok) {
              decoded = await ctx.decodeAudioData(await res.arrayBuffer());
              detectedBpm = estimateAudioBpm(decoded, track.bpm);
            }
          }
        } else {
          decoded = await renderCrateTrackBuffer(track);
        }
      }

      if (!decoded) {
        setStatusMsg(`Unable to decode audio for "${track.title}".`);
        return;
      }

      stopDeck(deckId, false);
      const setter = deckId === 'A' ? setDeckA : setDeckB;
      const beatSec = 60 / Math.max(40, detectedBpm);
      const stemsPreset =
        stemVariant === 'acapella'
          ? { vocals: 1, drums: 0, bass: 0, melody: 0 }
          : stemVariant === 'instrumental'
          ? { vocals: 0, drums: 1, bass: 1, melody: 1 }
          : stemVariant === 'drums_bass'
          ? { vocals: 0, drums: 1, bass: 1, melody: 0 }
          : { vocals: 1, drums: 1, bass: 1, melody: 1 };

      setter((d) => ({
        ...d,
        title: track.title,
        artist: track.artist,
        coverHue: track.coverHue,
        baseBpm: detectedBpm,
        camelotKey: track.camelotKey,
        buffer: decoded,
        loopBeats: null,
        loopStartSec: null,
        stems: stemsPreset,
        hotCues: [
          0,
          Number((beatSec * 4).toFixed(2)),
          Number((beatSec * 8).toFixed(2)),
          Number((beatSec * 16).toFixed(2)),
          null,
          null,
          null,
          null,
        ],
      }));
      if (deckId === 'A') setLoadedIdA(track.id);
      else setLoadedIdB(track.id);

      setLibraryTracks((prev) =>
        prev.map((item) =>
          item.id === track.id
            ? {
                ...item,
                playCount: item.playCount + 1,
                lastPlay: new Date().toTimeString().slice(0, 5),
              }
            : item
        )
      );
      setStatusMsg(
        `Loaded "${track.title}" (${detectedBpm.toFixed(1)} BPM · ${track.camelotKey}) on Deck ${deckId}.`
      );
    } catch {
      setStatusMsg(`Failed to load "${track.title}" onto Deck ${deckId}.`);
    } finally {
      setLoadingTrackId(null);
    }
  };

  // Upload local files directly to a deck or browser
  const handleLoadDeckFile = async (id: DeckId, file: File) => {
    try {
      const ctx = getAudioContext();
      const buf = await ctx.decodeAudioData(await file.arrayBuffer());
      const bpm = estimateAudioBpm(buf, 120);
      const cleanName = file.name.replace(/\.[^/.]+$/, '');
      const localTrack: DjCrateTrack = {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: cleanName,
        artist: 'Local File',
        remix: file.name.split('.').pop()?.toUpperCase() || 'AUDIO',
        genre: 'Imported',
        bpm,
        camelotKey: '08A',
        durationSec: buf.duration,
        year: 2026,
        album: 'Local Disk',
        rating: 5,
        playCount: 1,
        firstSeen: new Date().toTimeString().slice(0, 5),
        lastPlay: new Date().toTimeString().slice(0, 5),
        comment: 'Imported directly to VirtualDJ deck',
        folder: 'local',
        localBuffer: buf,
        coverHue: 210,
      };
      setLibraryTracks((prev) => [localTrack, ...prev]);
      await handleLoadTrackToDeck(id, localTrack);
    } catch {
      setStatusMsg(`Could not decode audio file "${file.name}".`);
    }
  };

  const handleUploadBrowserFiles = async (files: FileList) => {
    const ctx = getAudioContext();
    const added: DjCrateTrack[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      try {
        const buf = await ctx.decodeAudioData(await f.arrayBuffer());
        const bpm = estimateAudioBpm(buf, 122);
        added.push({
          id: `local-${Date.now()}-${i}`,
          title: f.name.replace(/\.[^/.]+$/, ''),
          artist: 'Local Import',
          remix: f.name.split('.').pop()?.toUpperCase() || 'WAV',
          genre: 'Imported',
          bpm,
          camelotKey: '08A',
          durationSec: buf.duration,
          year: 2026,
          album: 'Local Disk',
          rating: 5,
          playCount: 0,
          firstSeen: new Date().toTimeString().slice(0, 5),
          lastPlay: '—',
          comment: 'User local folder import',
          folder: 'local',
          localBuffer: buf,
          coverHue: (i * 47 + 180) % 360,
        });
      } catch {
        // skip unsupported format
      }
    }
    if (added.length > 0) {
      setLibraryTracks((prev) => [...added, ...prev]);
      setStatusMsg(`Imported ${added.length} local audio file(s) into DJ browser.`);
    }
  };

  // Sandbox Preview Audition in Inspector
  const handleToggleAuditionTrack = async (track: DjCrateTrack) => {
    if (auditioningTrackId === track.id) {
      try {
        auditionSourceRef.current?.stop();
      } catch {
        // ignored
      }
      auditionSourceRef.current = null;
      setAuditioningTrackId(null);
      return;
    }

    try {
      auditionSourceRef.current?.stop();
    } catch {
      // ignored
    }

    setAuditioningTrackId(track.id);
    const { ctx, cueBus } = ensureMasterBus();
    if (ctx.state === 'suspended') await ctx.resume();
    const buf = track.localBuffer || (await renderCrateTrackBuffer(track));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = 0.7;
    src.connect(g).connect(cueBus);
    src.onended = () => setAuditioningTrackId(null);
    src.start();
    auditionSourceRef.current = src;
  };

  // Live DJ Talkover Microphone Toggle
  const handleToggleMic = async () => {
    if (micEnabled) {
      setMicEnabled(false);
      return;
    }
    try {
      const { ctx, bus } = ensureMasterBus();
      if (ctx.state === 'suspended') await ctx.resume();
      if (!micStreamRef.current) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const src = ctx.createMediaStreamSource(stream);
        const gain = ctx.createGain();
        gain.gain.value = micVolume;
        src.connect(gain).connect(bus);
        micStreamRef.current = stream;
        micSourceRef.current = src;
        micGainRef.current = gain;
      }
      setMicEnabled(true);
      setStatusMsg('Live DJ Talkover Microphone active on Master Bus.');
    } catch {
      setStatusMsg('Microphone permission denied or unavailable on this browser.');
    }
  };

  // Live Mix Recorder (MediaRecorder)
  const handleToggleRecordMix = () => {
    if (recordingMix && mixRecorderRef.current) {
      mixRecorderRef.current.stop();
      setRecordingMix(false);
      return;
    }
    const { dest } = ensureMasterBus();
    mixChunksRef.current = [];
    try {
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';
      const rec = new MediaRecorder(dest.stream, { mimeType });
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) mixChunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        const blob = new Blob(mixChunksRef.current, { type: mimeType });
        if (recordedMixUrl) URL.revokeObjectURL(recordedMixUrl);
        const url = URL.createObjectURL(blob);
        setRecordedMixUrl(url);
        setRecordedMixFilename(`sounddeck-vdj-mix-${Date.now()}.webm`);
        setStatusMsg('DJ Live Set mix recorded! Click FILE to download.');
      };
      rec.start(250);
      mixRecorderRef.current = rec;
      setRecordingMix(true);
      setStatusMsg('Recording live stereo DJ performance...');
    } catch {
      setStatusMsg('MediaRecorder unsupported in this browser context.');
    }
  };

  // Phrase & Stem-Swap Automix
  const handleTriggerAutomix = (direction: 'AtoB' | 'BtoA') => {
    if (automixActive) return;
    const incomingId: DeckId = direction === 'AtoB' ? 'B' : 'A';
    const outgoingId: DeckId = direction === 'AtoB' ? 'A' : 'B';
    const incomingDeck = deckStateRef.current[incomingId];
    const outgoingDeck = deckStateRef.current[outgoingId];
    if (!incomingDeck.buffer) return;

    setAutomixActive(true);
    const outLiveBpm = outgoingDeck.baseBpm * (1 + outgoingDeck.pitchPct / 100);
    const durationMs = Math.max(2000, Math.min(12000, (60 / outLiveBpm) * automixBeats * 1000));
    const requiredPitch = Math.max(
      -16,
      Math.min(16, Number(((outLiveBpm / incomingDeck.baseBpm - 1) * 100).toFixed(1)))
    );
    const setIncoming = incomingId === 'A' ? setDeckA : setDeckB;
    const setOutgoing = outgoingId === 'A' ? setDeckA : setDeckB;

    const prepared: VdjDeckModel = {
      ...incomingDeck,
      pitchPct: requiredPitch,
      lowEq: automixBassSwap ? -18 : incomingDeck.lowEq,
    };
    setIncoming(prepared);
    if (!incomingDeck.playing) startDeck(prepared, 0);

    const startTime = performance.now();
    const startXf = direction === 'AtoB' ? 0 : 1;
    const endXf = direction === 'AtoB' ? 1 : 0;

    setStatusMsg(`Automixing Deck ${outgoingId} → Deck ${incomingId} (${automixBeats} beats)...`);

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      const eased = t * t * (3 - 2 * t);
      setCrossfader(startXf + (endXf - startXf) * eased);

      if (automixBassSwap) {
        const bassRatio = Math.max(0, Math.min(1, (t - 0.35) / 0.3));
        setIncoming((d) => ({ ...d, lowEq: Math.round(-18 + bassRatio * 18) }));
        setOutgoing((d) => ({ ...d, lowEq: Math.round(-bassRatio * 18) }));
      }

      if (t < 1) {
        window.requestAnimationFrame(step);
      } else {
        setAutomixActive(false);
        setOutgoing((d) => ({ ...d, lowEq: 0 }));
        setStatusMsg(`Phrase Automix locked onto Deck ${incomingId}.`);
      }
    };
    window.requestAnimationFrame(step);
  };

  const handleUpdateDeck = (id: DeckId, updater: (d: VdjDeckModel) => VdjDeckModel) => {
    if (id === 'A') setDeckA(updater);
    else setDeckB(updater);
  };

  const activeReferenceKey = crossfader <= 0.5 ? deckA.camelotKey : deckB.camelotKey;
  const activeDeckBpm =
    crossfader <= 0.5
      ? deckA.baseBpm * (1 + deckA.pitchPct / 100)
      : deckB.baseBpm * (1 + deckB.pitchPct / 100);

  return (
    <div className="space-y-2 text-slate-100">
      {/* Top VirtualDJ Utility Bar */}
      <VdjTopHeaderBar
        userLabel={userEmail || 'POZNANUNDIA@GMAIL.COM'}
        layoutMode={layoutMode}
        sandboxMode={sandboxMode}
        masterVu={vuLevels.master}
        beatPhaseA={beatPhases.a}
        beatPhaseB={beatPhases.b}
        deckAPlaying={deckA.playing}
        deckBPlaying={deckB.playing}
        recordingMix={recordingMix}
        broadcasting={broadcasting}
        quantizeEnabled={quantizeGlobal}
        onChangeLayout={(mode) => {
          setLayoutMode(mode);
          if (mode === 'PERFORMANCE') setSideviewTab('Sampler');
          if (mode === 'STEMS 2.0') setEqMode('MODERN_STEMS');
        }}
        onToggleSandbox={() => {
          setSandboxMode((v) => {
            const next = !v;
            setStatusMsg(
              next
                ? 'Sandbox Mode ON — main audience volume attenuated to monitor/preview transitions safely.'
                : 'Sandbox Mode OFF — live audience output at full gain.'
            );
            return next;
          });
        }}
        onToggleQuantize={() => setQuantizeGlobal((q) => !q)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {statusMsg && (
        <div className="px-3 py-1.5 rounded bg-[#181A1F] border border-cyan-500/40 text-[11px] font-mono text-cyan-200 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>{statusMsg}</span>
          </span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="text-slate-400 hover:text-white text-[10px]"
          >
            DISMISS
          </button>
        </div>
      )}

      {/* Full-Width Stacked Dual Scrolling Waveforms (Cyan Deck A top, Red Deck B bottom) */}
      <VdjStackedWaveforms
        deckA={deckA}
        deckB={deckB}
        crossfader={crossfader}
        getDeckPositionSec={getDeckPositionSec}
        onSeekDeck={seekDeckTo}
        onPhaseAlign={handlePhaseAlign}
      />

      {/* Core Dual VirtualDJ Decks + Center Multi-Tab Mixer */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-2 items-stretch">
        <div className="xl:col-span-5">
          <VdjDeckUnit
            deck={deckA}
            otherDeckPlaying={deckB.playing}
            compactLayout={layoutMode === 'STARTER'}
            stemsFirstLayout={layoutMode === 'STEMS 2.0'}
            getDeckPositionSec={getDeckPositionSec}
            onUpdateDeck={(u) => handleUpdateDeck('A', u)}
            onTogglePlay={() => (deckA.playing ? stopDeck('A', true) : startDeck(deckA))}
            onCueButton={() => {
              const cue0 = deckA.hotCues[0] ?? 0;
              stopDeck('A', false);
              deckClocksRef.current.A.offsetSec = cue0;
            }}
            onSyncButton={() => handleSyncDeck('A')}
            onSeekTo={(sec) => seekDeckTo('A', sec)}
            onToggleLoopBeats={(b) => handleToggleLoopBeats('A', b)}
            onSetLoopIn={() => handleSetLoopIn('A')}
            onSetLoopOut={() => handleSetLoopOut('A')}
            onScratchStart={(e) => handleScratchStart('A', e)}
            onTriggerBrake={() => handleVinylBrake('A')}
            onTriggerBackspin={() => handleBackspin('A')}
            onEjectDeck={() => {
              stopDeck('A', false);
              setDeckA((d) => ({ ...d, buffer: null, title: 'Drag a song on this deck to load it', artist: '' }));
              setLoadedIdA(null);
            }}
            onUploadFile={(file) => void handleLoadDeckFile('A', file)}
            onDropTrackId={(tid) => {
              const found = libraryTracks.find((t) => t.id === tid);
              if (found) void handleLoadTrackToDeck('A', found);
            }}
            onTriggerSampler={handleTriggerSampler}
          />
        </div>

        <div className="xl:col-span-2">
          <VdjCenterMixer
            activeTab={mixerTab}
            eqMode={eqMode}
            deckA={deckA}
            deckB={deckB}
            channelVolA={channelVolA}
            channelVolB={channelVolB}
            crossfader={crossfader}
            crossfaderCurve={crossfaderCurve}
            hamsterReverse={hamsterReverse}
            masterVolume={masterVolume}
            headphoneVolume={headphoneVolume}
            cueMix={cueMix}
            micEnabled={micEnabled}
            micVolume={micVolume}
            masterFxName={masterFxName}
            masterFxEnabled={masterFxEnabled}
            mixFxLinked={mixFxLinked}
            recordingMix={recordingMix}
            broadcasting={broadcasting}
            recordedMixUrl={recordedMixUrl}
            recordedMixFilename={recordedMixFilename}
            vuLevels={vuLevels}
            onChangeTab={setMixerTab}
            onChangeEqMode={setEqMode}
            onUpdateDeck={handleUpdateDeck}
            onChangeChannelVol={(id, val) =>
              id === 'A' ? setChannelVolA(val) : setChannelVolB(val)
            }
            onChangeCrossfader={setCrossfader}
            onChangeCrossfaderCurve={setCrossfaderCurve}
            onToggleHamster={() => setHamsterReverse((h) => !h)}
            onChangeMasterVolume={setMasterVolume}
            onChangeHeadphoneVolume={setHeadphoneVolume}
            onChangeCueMix={setCueMix}
            onToggleMic={() => void handleToggleMic()}
            onChangeMicVolume={setMicVolume}
            onChangeMasterFxName={setMasterFxName}
            onToggleMasterFx={() => setMasterFxEnabled((v) => !v)}
            onToggleMixFx={() => setMixFxLinked((v) => !v)}
            onToggleRecordMix={handleToggleRecordMix}
            onToggleBroadcast={() => {
              setBroadcasting((b) => {
                const next = !b;
                setStatusMsg(
                  next
                    ? 'Live Internet Broadcast Server active (192 kbps Icecast Relay Ready).'
                    : 'Broadcast stream disconnected.'
                );
                return next;
              });
            }}
            onTriggerScratchFx={handleTriggerSampler}
          />
        </div>

        <div className="xl:col-span-5">
          <VdjDeckUnit
            deck={deckB}
            otherDeckPlaying={deckA.playing}
            compactLayout={layoutMode === 'STARTER'}
            stemsFirstLayout={layoutMode === 'STEMS 2.0'}
            getDeckPositionSec={getDeckPositionSec}
            onUpdateDeck={(u) => handleUpdateDeck('B', u)}
            onTogglePlay={() => (deckB.playing ? stopDeck('B', true) : startDeck(deckB))}
            onCueButton={() => {
              const cue0 = deckB.hotCues[0] ?? 0;
              stopDeck('B', false);
              deckClocksRef.current.B.offsetSec = cue0;
            }}
            onSyncButton={() => handleSyncDeck('B')}
            onSeekTo={(sec) => seekDeckTo('B', sec)}
            onToggleLoopBeats={(b) => handleToggleLoopBeats('B', b)}
            onSetLoopIn={() => handleSetLoopIn('B')}
            onSetLoopOut={() => handleSetLoopOut('B')}
            onScratchStart={(e) => handleScratchStart('B', e)}
            onTriggerBrake={() => handleVinylBrake('B')}
            onTriggerBackspin={() => handleBackspin('B')}
            onEjectDeck={() => {
              stopDeck('B', false);
              setDeckB((d) => ({ ...d, buffer: null, title: 'Drag a song on this deck to load it', artist: '' }));
              setLoadedIdB(null);
            }}
            onUploadFile={(file) => void handleLoadDeckFile('B', file)}
            onDropTrackId={(tid) => {
              const found = libraryTracks.find((t) => t.id === tid);
              if (found) void handleLoadTrackToDeck('B', found);
            }}
            onTriggerSampler={handleTriggerSampler}
          />
        </div>
      </div>

      {/* Bottom 3-Pane VirtualDJ Browser, Sideview & Track Info Inspector */}
      <VdjBrowserAndSideview
        tracks={libraryTracks}
        loadedDeckATrackId={loadedIdA}
        loadedDeckBTrackId={loadedIdB}
        activeReferenceKey={activeReferenceKey}
        activeDeckBpm={activeDeckBpm}
        activeDeckPlayingPosSec={beatPhases.activePosSec}
        sideviewTab={sideviewTab}
        sidelist={sidelist}
        automixActive={automixActive}
        automixBeats={automixBeats}
        automixBassSwap={automixBassSwap}
        samplerVolume={samplerVolume}
        auditioningTrackId={auditioningTrackId}
        loadingTrackId={loadingTrackId}
        onChangeSideviewTab={setSideviewTab}
        onLoadTrackToDeck={(deckId, track) => void handleLoadTrackToDeck(deckId, track, 'full')}
        onLoadTrackRemixVariant={(deckId, track, variant) =>
          void handleLoadTrackToDeck(deckId, track, variant)
        }
        onUploadLocalFiles={(files) => void handleUploadBrowserFiles(files)}
        onToggleAuditionTrack={(track) => void handleToggleAuditionTrack(track)}
        onUpdateTrackMeta={(tid, patch) =>
          setLibraryTracks((prev) =>
            prev.map((item) => (item.id === tid ? { ...item, ...patch } : item))
          )
        }
        onAddToSidelist={(track) =>
          setSidelist((prev) => [
            ...prev,
            { id: `sl-${track.id}-${Date.now()}`, track },
          ])
        }
        onRemoveFromSidelist={(itemId) =>
          setSidelist((prev) => prev.filter((item) => item.id !== itemId))
        }
        onTriggerAutomix={handleTriggerAutomix}
        onChangeAutomixBeats={setAutomixBeats}
        onChangeAutomixBassSwap={setAutomixBassSwap}
        onTriggerSampler={handleTriggerSampler}
        onChangeSamplerVolume={setSamplerVolume}
        onKaraokeVocalMute={(deckId) => {
          handleUpdateDeck(deckId, (d) => ({
            ...d,
            stems: { ...d.stems, vocals: d.stems.vocals > 0.1 ? 0 : 1 },
          }));
          setStatusMsg(`Toggled Karaoke Vocal Remover on Deck ${deckId}.`);
        }}
        onKaraokeKeyShift={(deckId, nextKey) => {
          handleUpdateDeck(deckId, (d) => ({ ...d, camelotKey: nextKey }));
          setStatusMsg(`Shifted Deck ${deckId} musical key to ${nextKey}.`);
        }}
      />

      {/* Audio & Performance Preferences Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-[#1E1F24] border border-[#383A44] p-4 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#2F3139] pb-2">
              <h3 className="text-sm font-bold text-slate-100">VirtualDJ Pro Audio &amp; Controls</h3>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs text-slate-300">
              <div className="p-2.5 rounded bg-[#141519] border border-[#2C2E34] space-y-1">
                <div className="font-semibold text-cyan-300">Shortcuts &amp; Hardware Feel</div>
                <p className="text-[11px] text-slate-400">
                  Drag any track from the bottom browser onto Deck A or Deck B. Double-click any knob
                  or the Crossfader to snap back to center. Two-finger swipe horizontally over the
                  mixer crossfader on touchscreens for smooth blends.
                </p>
              </div>
              <div className="p-2.5 rounded bg-[#141519] border border-[#2C2E34] space-y-1">
                <div className="font-semibold text-amber-300">Sampler Hotkeys</div>
                <p className="text-[11px] font-mono text-slate-400">
                  Q / W / E / R · A / S / D / F · 1–8 trigger the 16 live Web Audio drops.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="w-full py-2 rounded bg-cyan-500 text-slate-950 font-bold text-xs"
            >
              Close Settings
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Helper for offline check readability
function originOrOfflineCheck(track: DjCrateTrack): boolean {
  return Boolean(track.folder === 'offline' && track.offlineId);
}
