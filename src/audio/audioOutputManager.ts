// Manages Audio Output Device selection (Bluetooth, Wired Earphones/Headset, Computer Speakers, TV/HDMI)
// across Web Audio API (AudioContext.setSinkId) and HTMLMediaElement (audio/video.setSinkId).

export type AudioOutputKind = 'default' | 'bluetooth' | 'headset' | 'speaker' | 'hdmi' | 'external';

export interface AudioOutputDeviceInfo {
  deviceId: string;
  label: string;
  kind: AudioOutputKind;
  isDefault: boolean;
  hasGenericLabel: boolean;
}

export interface AudioOutputState {
  supported: boolean;
  selectAudioOutputSupported: boolean;
  selectedSinkId: string;
  devices: AudioOutputDeviceInfo[];
  permissionNeeded: boolean;
  lastError: string | null;
  busy: boolean;
}

const SINK_STORAGE_KEY = 'sounddeck_audio_output_sink_id';

let selectedSinkId = (() => {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(SINK_STORAGE_KEY) || '';
  } catch {
    return '';
  }
})();

let currentDevices: AudioOutputDeviceInfo[] = [];
let permissionNeeded = false;
let lastError: string | null = null;
let busy = false;
let deviceChangeAttached = false;
let registeredContext: AudioContext | null = null;

const registeredElements = new Set<HTMLMediaElement>();
const listeners = new Set<(state: AudioOutputState) => void>();

export function isAudioOutputSelectionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const protoHasSink =
    typeof HTMLMediaElement !== 'undefined' &&
    'setSinkId' in HTMLMediaElement.prototype;
  const ctxHasSink =
    typeof AudioContext !== 'undefined' &&
    'setSinkId' in AudioContext.prototype;
  return Boolean(protoHasSink || ctxHasSink);
}

export function isSelectAudioOutputSupported(): boolean {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices) return false;
  return typeof (navigator.mediaDevices as MediaDevices & { selectAudioOutput?: unknown }).selectAudioOutput === 'function';
}

export function classifyAudioOutputDevice(label: string, deviceId: string): AudioOutputKind {
  if (deviceId === 'default' || deviceId === '') return 'default';
  const lower = label.toLowerCase();
  if (
    lower.includes('bluetooth') ||
    lower.includes('airpods') ||
    lower.includes('buds') ||
    lower.includes('freebuds') ||
    lower.includes('jbl') ||
    lower.includes('bose') ||
    lower.includes('beats') ||
    lower.includes('sony wh') ||
    lower.includes('sony wf') ||
    lower.includes('hands-free') ||
    lower.includes('a2dp') ||
    lower.includes('wireless')
  ) {
    return 'bluetooth';
  }
  if (
    lower.includes('headphone') ||
    lower.includes('headset') ||
    lower.includes('earphone') ||
    lower.includes('earpiece') ||
    lower.includes('wired') ||
    lower.includes('aux') ||
    lower.includes('3.5mm') ||
    lower.includes('jack') ||
    lower.includes('usb audio') ||
    lower.includes('type-c')
  ) {
    return 'headset';
  }
  if (
    lower.includes('hdmi') ||
    lower.includes('displayport') ||
    lower.includes('nvidia') ||
    lower.includes('amd high') ||
    lower.includes('tv') ||
    lower.includes('monitor') ||
    lower.includes('chromecast') ||
    lower.includes('cast')
  ) {
    return 'hdmi';
  }
  if (
    lower.includes('speaker') ||
    lower.includes('realtek') ||
    lower.includes('built-in') ||
    lower.includes('internal') ||
    lower.includes('macbook') ||
    lower.includes('stereo')
  ) {
    return 'speaker';
  }
  return 'external';
}

export function getAudioOutputState(): AudioOutputState {
  return {
    supported: isAudioOutputSelectionSupported(),
    selectAudioOutputSupported: isSelectAudioOutputSupported(),
    selectedSinkId,
    devices: currentDevices,
    permissionNeeded,
    lastError,
    busy,
  };
}

function notifyListeners(): void {
  const snapshot = getAudioOutputState();
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {
      // ignore subscriber errors
    }
  });
}

function saveSelectedSinkId(sinkId: string): void {
  selectedSinkId = sinkId;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SINK_STORAGE_KEY, sinkId);
    } catch {
      // ignore storage quota errors
    }
  }
}

export async function applySinkToAudioContext(
  ctx: AudioContext | null,
  sinkId = selectedSinkId
): Promise<boolean> {
  if (!ctx) return false;
  const sinkCtx = ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
  if (typeof sinkCtx.setSinkId !== 'function') return false;
  try {
    await sinkCtx.setSinkId(sinkId || '');
    return true;
  } catch (err) {
    // Fallback to default if previously saved device was unplugged
    if (sinkId) {
      try {
        await sinkCtx.setSinkId('');
      } catch {
        // ignore fallback failure
      }
    }
    lastError =
      err instanceof Error
        ? err.message
        : 'Could not route Web Audio context to selected output.';
    notifyListeners();
    return false;
  }
}

export async function applySinkToMediaElement(
  el: HTMLMediaElement | null,
  sinkId = selectedSinkId
): Promise<boolean> {
  if (!el) return false;
  const sinkEl = el as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };
  if (typeof sinkEl.setSinkId !== 'function') return false;
  try {
    await sinkEl.setSinkId(sinkId || '');
    return true;
  } catch {
    if (sinkId) {
      try {
        await sinkEl.setSinkId('');
      } catch {
        // ignore
      }
    }
    return false;
  }
}

export function registerAudioContextForOutput(ctx: AudioContext): void {
  registeredContext = ctx;
  if (selectedSinkId) {
    void applySinkToAudioContext(ctx, selectedSinkId);
  }
}

export function registerMediaElementForOutput(el: HTMLMediaElement | null): () => void {
  if (!el) return () => {};
  registeredElements.add(el);
  if (selectedSinkId) {
    void applySinkToMediaElement(el, selectedSinkId);
  }
  return () => {
    registeredElements.delete(el);
  };
}

export async function setAudioOutputDevice(sinkId: string): Promise<boolean> {
  lastError = null;
  saveSelectedSinkId(sinkId);
  notifyListeners();

  let anyApplied = false;
  if (registeredContext) {
    const ok = await applySinkToAudioContext(registeredContext, sinkId);
    if (ok) anyApplied = true;
  }
  for (const el of Array.from(registeredElements)) {
    if (!el.isConnected && el.paused) {
      registeredElements.delete(el);
      continue;
    }
    const ok = await applySinkToMediaElement(el, sinkId);
    if (ok) anyApplied = true;
  }
  notifyListeners();
  return anyApplied || sinkId === '' || sinkId === 'default';
}

export async function refreshAudioOutputDevices(): Promise<AudioOutputDeviceInfo[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    currentDevices = [];
    notifyListeners();
    return [];
  }

  attachDeviceChangeListener();

  try {
    const raw = await navigator.mediaDevices.enumerateDevices();
    const outputs = raw.filter((d) => d.kind === 'audiooutput');

    const hasGeneric = outputs.some((d) => !d.label || d.label.trim() === '');
    permissionNeeded = outputs.length === 0 || (outputs.length <= 1 && hasGeneric);

    currentDevices = outputs.map((d, idx) => {
      const cleanLabel =
        d.label && d.label.trim()
          ? d.label.trim()
          : d.deviceId === 'default' || idx === 0
          ? 'System Default Output (Speakers / Active Bluetooth)'
          : `Audio Output Device ${idx + 1}`;
      return {
        deviceId: d.deviceId,
        label: cleanLabel,
        kind: classifyAudioOutputDevice(cleanLabel, d.deviceId),
        isDefault: d.deviceId === 'default' || d.deviceId === '',
        hasGenericLabel: !d.label || d.label.trim() === '',
      };
    });

    // Ensure at least one fallback default option exists when browser enumerates outputs
    if (currentDevices.length === 0) {
      currentDevices = [
        {
          deviceId: 'default',
          label: 'System Default Output (Phone / Speakers / Bluetooth)',
          kind: 'default',
          isDefault: true,
          hasGenericLabel: true,
        },
      ];
    }

    // If persisted sinkId disappeared (e.g., earphones unplugged), gracefully fall back to default
    if (
      selectedSinkId &&
      selectedSinkId !== 'default' &&
      !currentDevices.some((d) => d.deviceId === selectedSinkId)
    ) {
      saveSelectedSinkId('');
      if (registeredContext) void applySinkToAudioContext(registeredContext, '');
      registeredElements.forEach((el) => void applySinkToMediaElement(el, ''));
    }

    notifyListeners();
    return currentDevices;
  } catch (err) {
    lastError =
      err instanceof Error ? err.message : 'Unable to list audio output devices.';
    notifyListeners();
    return currentDevices;
  }
}

export async function promptAndSelectAudioOutputDevice(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices) {
    lastError = 'Media devices API is unavailable in this browser.';
    notifyListeners();
    return false;
  }
  busy = true;
  lastError = null;
  notifyListeners();

  try {
    const md = navigator.mediaDevices as MediaDevices & {
      selectAudioOutput?: (opts?: { deviceId?: string }) => Promise<MediaDeviceInfo>;
    };

    if (typeof md.selectAudioOutput === 'function') {
      const picked = await md.selectAudioOutput();
      await refreshAudioOutputDevices();
      if (picked?.deviceId) {
        await setAudioOutputDevice(picked.deviceId);
        return true;
      }
    }

    // Standard fallback: brief microphone permission request unlocks Bluetooth & wired headset output labels
    if (typeof md.getUserMedia === 'function') {
      const tempStream = await md.getUserMedia({ audio: true, video: false });
      tempStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      await refreshAudioOutputDevices();
      return true;
    }

    lastError = 'Audio device picker is not supported by this browser.';
    return false;
  } catch (err) {
    if (err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
      lastError = 'Device access was dismissed. Allow audio permission to list Bluetooth & wired speakers.';
    } else {
      lastError = err instanceof Error ? err.message : 'Could not detect connected speakers.';
    }
    return false;
  } finally {
    busy = false;
    notifyListeners();
  }
}

function handleDeviceChange(): void {
  void refreshAudioOutputDevices();
}

export function attachDeviceChangeListener(): void {
  if (deviceChangeAttached || typeof navigator === 'undefined' || !navigator.mediaDevices) {
    return;
  }
  deviceChangeAttached = true;
  try {
    navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);
  } catch {
    // ignore older browsers
  }
}

export function subscribeAudioOutputState(
  listener: (state: AudioOutputState) => void
): () => void {
  listeners.add(listener);
  attachDeviceChangeListener();
  void refreshAudioOutputDevices();
  listener(getAudioOutputState());
  return () => {
    listeners.delete(listener);
  };
}
