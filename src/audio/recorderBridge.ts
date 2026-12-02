import { useEffect, useState } from 'react';
import type { GlobalSearchTrack } from '../types/discoverPlayer';
import type { AutoRecordFormat, CaptureProgressStage } from './autoCaptureManager';

export interface RecorderCaptureBannerState {
  status: 'saving' | 'saved' | 'error';
  stage?: CaptureProgressStage;
  title: string;
  message: string;
  blob?: Blob;
  fileName?: string;
  format?: AutoRecordFormat;
}

export interface RecorderBridgeSnapshot {
  track: GlobalSearchTrack | null;
  mode: 'preview' | 'full';
  provider: 'audio' | 'youtube' | 'soundcloud';
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  isLiveRecording: boolean;
  isRecordingPaused: boolean;
  recordedElapsedSec: number;
  recordedBytes: number;
  visualizerBars: number[];
  captureBanner: RecorderCaptureBannerState | null;
  recordingModeLabel:
    | 'web_audio'
    | 'tab_audio'
    | 'youtube_stream'
    | 'soundcloud_stream'
    | 'mdundo_stream'
    | 'idle';
  captureFormat: AutoRecordFormat;
}

export type RecorderBridgeCommand =
  | 'toggleRecord'
  | 'saveFullNow'
  | 'discard'
  | 'togglePlayPause'
  | 'dismissBanner';

const STATE_EVENT = 'sounddeck-recorder-state';
const COMMAND_EVENT = 'sounddeck-recorder-command';

const DEFAULT_SNAPSHOT: RecorderBridgeSnapshot = {
  track: null,
  mode: 'preview',
  provider: 'audio',
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  isLiveRecording: false,
  isRecordingPaused: false,
  recordedElapsedSec: 0,
  recordedBytes: 0,
  visualizerBars: Array(12).fill(14),
  captureBanner: null,
  recordingModeLabel: 'idle',
  captureFormat: 'mp3',
};

let latestSnapshot: RecorderBridgeSnapshot = DEFAULT_SNAPSHOT;

export function publishRecorderBridgeState(snapshot: RecorderBridgeSnapshot): void {
  latestSnapshot = snapshot;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<RecorderBridgeSnapshot>(STATE_EVENT, { detail: snapshot }));
  }
}

export function resetRecorderBridgeState(): void {
  publishRecorderBridgeState(DEFAULT_SNAPSHOT);
}

export function getLatestRecorderBridgeState(): RecorderBridgeSnapshot {
  return latestSnapshot;
}

export function dispatchRecorderCommand(command: RecorderBridgeCommand): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<RecorderBridgeCommand>(COMMAND_EVENT, { detail: command }));
  }
}

export function subscribeRecorderCommands(
  handler: (command: RecorderBridgeCommand) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (ev: Event) => {
    const custom = ev as CustomEvent<RecorderBridgeCommand>;
    if (custom.detail) {
      handler(custom.detail);
    }
  };
  window.addEventListener(COMMAND_EVENT, listener);
  return () => window.removeEventListener(COMMAND_EVENT, listener);
}

export function useRecorderBridgeState(): RecorderBridgeSnapshot {
  const [snapshot, setSnapshot] = useState<RecorderBridgeSnapshot>(() => latestSnapshot);

  useEffect(() => {
    const listener = (ev: Event) => {
      const custom = ev as CustomEvent<RecorderBridgeSnapshot>;
      if (custom.detail) {
        setSnapshot(custom.detail);
      }
    };
    window.addEventListener(STATE_EVENT, listener);
    return () => window.removeEventListener(STATE_EVENT, listener);
  }, []);

  return snapshot;
}
