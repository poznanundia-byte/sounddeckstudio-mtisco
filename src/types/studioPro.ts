export type ProjectCategory = 'beat' | 'recording' | 'song';

export type StudioWorkspaceView =
  | 'dashboard'
  | 'producer_hub'
  | 'daw'
  | 'melody_pattern_editor'
  | 'extreme_melody'
  | 'african_library'
  | 'vocal_stems'
  | 'mastering'
  | 'assistant_collab'
  | 'lyria_ai';

export type InstrumentId =
  | '808_sub'
  | 'rhodes_ep'
  | 'synth_lead'
  | 'kalimba_log'
  | 'brass_stab'
  | 'gospel_organ';

export interface MidiNote {
  id: string;
  pitch: number; // MIDI 36..96
  startStep: number; // 16th-note grid position 0..31
  durationSteps: number; // >= 1
  velocity: number; // 0.1..1.0
  instrument: InstrumentId;
  ratchet?: 1 | 2 | 3 | 4; // Sub-step roll repeats (1x..4x)
  microShiftPct?: number; // -45..+45% of a 16th step (pocket / strum / humanize)
  glide?: boolean; // Portamento / 808 slide from preceding note
  probability?: number; // 0.1..1.0 trigger likelihood
}

export interface PadMelodyNote {
  id: string;
  pitch: number; // MIDI 36..84
  startStep: number; // 0..31
  durationSteps: number; // 1..16
  velocity: number; // 0.15..1.0
  padId: string; // DrumPadId assigned to this note
}

export interface BeatStepDetail {
  velocity: number; // 0.15..1.0
  ratchet: 1 | 2 | 3 | 4; // Drum roll repeats inside step
  probability: number; // 0.1..1.0
  microShiftPct: number; // -40..+40% step offset
  flam?: boolean; // Grace-note flam
}

export interface AutomationPoint {
  timeSec: number;
  value: number; // 0..1 normalized (e.g. 0.5 = unity 0dB for volume, center 0 for pan)
}

export interface ProEffectsRackState {
  bypassAll: boolean;
  eq: {
    enabled: boolean;
    lowGainDb: number;
    lowFreqHz: number;
    midGainDb: number;
    midFreqHz: number;
    highGainDb: number;
    highFreqHz: number;
  };
  compressor: {
    enabled: boolean;
    thresholdDb: number;
    ratio: number;
    attackSec: number;
    releaseSec: number;
  };
  limiter: {
    enabled: boolean;
    ceilingDb: number;
    releaseSec: number;
  };
  reverb: {
    enabled: boolean;
    decaySec: number;
    dampingHz: number;
    mix: number;
  };
  delay: {
    enabled: boolean;
    timeSec: number;
    feedback: number;
    mix: number;
  };
  distortion: {
    enabled: boolean;
    drive: number; // 0..100
    toneHz: number;
    mix: number;
  };
  chorus: {
    enabled: boolean;
    rateHz: number;
    depthMs: number;
    mix: number;
  };
  noiseGate: {
    enabled: boolean;
    thresholdDb: number;
    attackMs: number;
    releaseMs: number;
  };
  pitchCorrection: {
    enabled: boolean;
    scale: 'A minor' | 'C major' | 'D minor' | 'G major' | 'Chromatic';
    speed: number; // 0.2..1.0
  };
}

export type CreatorPersonaId =
  | 'songwriter'
  | 'beat_maker'
  | 'composer'
  | 'podcaster'
  | 'mix_engineer'
  | 'sound_designer';

export type DawToolMode = 'smart' | 'select' | 'move' | 'split' | 'draw' | 'erase';

export type ScreensetId = 1 | 2 | 3 | 4 | 5;

export type TrackBusId = 'main' | 'drums_bus' | 'vocal_bus' | 'inst_bus';

export interface ArrangerSectionBlock {
  id: string;
  name: string;
  startBar: number;
  lengthBars: number;
  color: string;
  chordHint?: string;
}

export interface LyricCueBlock {
  id: string;
  startBar: number;
  lengthBars: number;
  text: string;
}

export interface TempoNode {
  id: string;
  bar: number;
  bpm: number;
}

export interface TakeLaneClip {
  id: string;
  label: string;
  buffer: AudioBuffer;
  durationSec: number;
  active: boolean;
  color: string;
}

export interface ProChannelStripState {
  bypass: boolean;
  eqEnabled: boolean;
  lowGainDb: number;
  lowFreqHz: number;
  lowMidGainDb: number;
  lowMidFreqHz: number;
  hiMidGainDb: number;
  hiMidFreqHz: number;
  highGainDb: number;
  highFreqHz: number;
  hpFreqHz: number;
  lpFreqHz: number;
  glossEnabled: boolean;
  limiterEnabled: boolean;
  limiterThreshDb: number;
  limiterCeilingDb: number;
  pc2aEnabled: boolean;
  pc2aGain: number; // 0..100
  pc2aPeakRed: number; // 0..100
  pc2aLimitMode: boolean;
  tapeEnabled: boolean;
  tapeDrive: number; // 0..100
  tapeSpeedIps: 7.5 | 15;
  tapeBias: number; // -50..50
  tapeNoise: boolean;
}

export interface TimelineClip {
  id: string;
  trackId: string;
  name: string;
  startSec: number;
  offsetInSourceSec: number;
  durationSec: number;
  sourceDurationSec: number;
  buffer: AudioBuffer;
  color: string;
  licenseType: 'original_synth' | 'user_recording' | 'african_library_original' | 'imported_external_check_clearance';
  licenseNote: string;
  storageUrl?: string;
  fadeInSec?: number;
  fadeOutSec?: number;
  gainDb?: number;
  reversed?: boolean;
}

export interface StudioTrack {
  id: string;
  name: string;
  kind: 'drums' | 'instrument' | 'vocal' | 'audio';
  instrument?: InstrumentId;
  color: string;
  muted: boolean;
  solo: boolean;
  armed: boolean;
  monitorInput?: boolean;
  readAutomation?: boolean;
  writeAutomation?: boolean;
  hiddenInTimeline?: boolean;
  busRoute?: TrackBusId;
  inputSource?: string;
  sendReverbPct?: number;
  sendDelayPct?: number;
  volumeGain: number; // 0..1.5
  pan: number; // -1..1
  effects: ProEffectsRackState;
  proChannel?: ProChannelStripState;
  automation: AutomationPoint[];
  clips: TimelineClip[];
  takeLanes?: TakeLaneClip[];
  takesExpanded?: boolean;
}

export interface MasterChainState {
  bypass: boolean;
  lowEqDb: number;
  midEqDb: number;
  highEqDb: number;
  multibandEnabled: boolean;
  lowThreshDb: number;
  midThreshDb: number;
  highThreshDb: number;
  stereoWidthPct: number; // 0..180 (100 = normal)
  limiterCeilingDb: number; // -6..-0.1
  outputGainDb: number; // -12..+9
}

export interface MasterTelemetryStats {
  peakDbfs: number;
  integratedLufsApprox: number;
  crestFactorDb: number;
  lowEnergyPct: number;
  midEnergyPct: number;
  highEnergyPct: number;
  stereoCorrelation: number;
  durationSec: number;
}

export interface ExportHistoryEntry {
  id: string;
  fileName: string;
  format: 'wav' | 'mp3' | 'stems' | 'backup_json';
  sampleRate: 44100 | 48000;
  bitDepth?: 16 | 24 | 32;
  createdAtIso: string;
  sizeBytes: number;
}

export interface SampleRightsLedgerItem {
  id: string;
  sourceName: string;
  category: string;
  licenseStatus: 'original_user' | 'original_studio_synth' | 'external_requires_clearance';
  attribution: string;
  verifiedRoyaltyFree: boolean;
}

export interface CollabRoleAssignment {
  id: string;
  email: string;
  displayName: string;
  role: 'producer' | 'artist' | 'engineer';
  splitPct: number;
  addedAtIso: string;
}

export interface TrackCommentItem {
  id: string;
  trackName: string;
  timestampSec: number;
  authorName: string;
  role: 'producer' | 'artist' | 'engineer';
  comment: string;
  createdAtIso: string;
}

export interface ProjectVersionSnapshot {
  id: string;
  label: string;
  summary: string;
  bpm: number;
  musicalKey: string;
  lyrics: string;
  createdBy: string;
  createdAtIso: string;
}

export type ProducerSectionEnergy = 'intro' | 'low' | 'build' | 'drop' | 'peak' | 'outro';

export interface ProducerArrangementSection {
  id: string;
  name: string;
  bars: number;
  energy: ProducerSectionEnergy;
  instrumentCues: string;
  vocalDirection: string;
}

export interface ProducerChecklistItem {
  id: string;
  phase: 'planning' | 'creation' | 'recording' | 'mixing';
  label: string;
  done: boolean;
  owner: 'Producer' | 'Artist' | 'Both';
}

export interface ProducerSessionPlan {
  artistName: string;
  producerName: string;
  sessionGoal: 'Single Release' | 'EP Track' | 'Beat Lease' | 'Live Acoustic / Band' | 'Remix';
  language: string;
  creativeVision: string;
  referenceTracks: string;
  sections: ProducerArrangementSection[];
  checklist: ProducerChecklistItem[];
  artistFeedbackNotes: string;
  updatedAtIso: string;
}

export function createDefaultProducerSessionPlan(): ProducerSessionPlan {
  return {
    artistName: '',
    producerName: '',
    sessionGoal: 'Single Release',
    language: 'Sheng / Kiswahili',
    creativeVision: '',
    referenceTracks: '',
    sections: [
      {
        id: 'sec_intro',
        name: 'Intro / Producer Tag',
        bars: 4,
        energy: 'intro',
        instrumentCues: 'Nyatiti + Pad Chord + Filter Rise',
        vocalDirection: 'Artist shoutout & breath count-in',
      },
      {
        id: 'sec_hook_1',
        name: 'Chorus / Hook 1',
        bars: 8,
        energy: 'drop',
        instrumentCues: '808 + Snare + Bounce Log + Shaker',
        vocalDirection: 'Main catchy hook + wide double stack',
      },
      {
        id: 'sec_verse_1',
        name: 'Verse 1',
        bars: 16,
        energy: 'build',
        instrumentCues: 'Kick + Rimshot + Sub Bass pocket',
        vocalDirection: 'Confident rhythmic pocket with crisp ad-libs',
      },
      {
        id: 'sec_hook_2',
        name: 'Chorus / Hook 2',
        bars: 8,
        energy: 'peak',
        instrumentCues: 'Full Kit + Isukuti + Kayamba + Brass',
        vocalDirection: 'Lead + octave hype backing',
      },
      {
        id: 'sec_outro',
        name: 'Outro',
        bars: 8,
        energy: 'outro',
        instrumentCues: 'Drop drums bar 5, leave Rhodes + Nyatiti',
        vocalDirection: 'Melodic outro hums & chant fade',
      },
    ],
    checklist: [
      { id: 'chk_1', phase: 'planning', label: 'Lock artist key, BPM, and reference vibe', done: true, owner: 'Both' },
      { id: 'chk_2', phase: 'creation', label: 'Load drum kit & assign Kenyan/global pad samples', done: false, owner: 'Producer' },
      { id: 'chk_3', phase: 'creation', label: 'Bounce 2-bar & full beat arrangement to DAW timeline', done: false, owner: 'Producer' },
      { id: 'chk_4', phase: 'recording', label: 'Track lead vocals, doubles, and hook harmonies', done: false, owner: 'Artist' },
      { id: 'chk_5', phase: 'mixing', label: 'Level balance, vocal EQ/compression, and -1dB limiter check', done: false, owner: 'Producer' },
    ],
    artistFeedbackNotes: '',
    updatedAtIso: new Date().toISOString(),
  };
}

