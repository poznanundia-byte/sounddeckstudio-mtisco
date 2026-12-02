import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bluetooth,
  Check,
  Headphones,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorSpeaker,
  Phone,
  PhoneIncoming,
  PhoneOff,
  RefreshCw,
  ShieldCheck,
  Speaker,
  SwitchCamera,
  Tv,
  Video,
  VideoOff,
  Volume2,
  X,
} from 'lucide-react';
import {
  promptAndSelectAudioOutputDevice,
  refreshAudioOutputDevices,
  registerMediaElementForOutput,
  setAudioOutputDevice,
  subscribeAudioOutputState,
  type AudioOutputDeviceInfo,
  type AudioOutputState,
} from '../../audio/audioOutputManager';
import type { CallCameraFacing, CallTargetParticipant, SocialCallPhase } from '../../hooks/useSocialCall';
import type { SocialCallRecord } from '../../services/webrtcCallService';

interface SoundDeckCallModalProps {
  activeCall: SocialCallRecord | null;
  incomingCall: SocialCallRecord | null;
  callPhase: SocialCallPhase;
  endedReason: string | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  micMuted: boolean;
  cameraOff: boolean;
  facingMode: CallCameraFacing;
  callDurationSec: number;
  callError: string | null;
  remoteParticipant: CallTargetParticipant | null;
  remoteMuted: boolean;
  remoteCameraOff: boolean;
  masterGain: number;
  onChangeMasterGain: (nextGain: number) => void;
  onAcceptIncoming: (asVideo?: boolean) => Promise<void>;
  onDeclineIncoming: () => Promise<void>;
  onEndCall: () => Promise<void>;
  onToggleMic: () => Promise<void>;
  onToggleCamera: () => Promise<void>;
  onSwitchCamera: () => Promise<void>;
  onClearError: () => void;
}

function formatCallDuration(totalSec: number): string {
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

function OutputDeviceIcon({
  kind,
  className = 'w-4 h-4',
}: {
  kind: AudioOutputDeviceInfo['kind'];
  className?: string;
}) {
  switch (kind) {
    case 'bluetooth':
      return <Bluetooth className={className} />;
    case 'headset':
      return <Headphones className={className} />;
    case 'hdmi':
      return <Tv className={className} />;
    case 'speaker':
      return <Speaker className={className} />;
    case 'external':
      return <MonitorSpeaker className={className} />;
    default:
      return <Volume2 className={className} />;
  }
}

export function SoundDeckCallModal({
  activeCall,
  incomingCall,
  callPhase,
  endedReason,
  localStream,
  remoteStream,
  micMuted,
  cameraOff,
  facingMode,
  callDurationSec,
  callError,
  remoteParticipant,
  remoteMuted,
  remoteCameraOff,
  masterGain,
  onChangeMasterGain,
  onAcceptIncoming,
  onDeclineIncoming,
  onEndCall,
  onToggleMic,
  onToggleCamera,
  onSwitchCamera,
  onClearError,
}: SoundDeckCallModalProps) {
  const [minimized, setMinimized] = useState(false);
  const [outputPickerOpen, setOutputPickerOpen] = useState(false);
  const [outputState, setOutputState] = useState<AudioOutputState | null>(null);

  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  // Subscribe to connected Bluetooth / wired headset / computer speaker devices
  useEffect(() => {
    return subscribeAudioOutputState(setOutputState);
  }, []);

  // Reset minimized state when a new call begins
  useEffect(() => {
    if (!activeCall) {
      setMinimized(false);
      setOutputPickerOpen(false);
    }
  }, [activeCall?.id]);

  // Register remote audio element to AudioOutputManager (routes to Bluetooth, Wired Headset, Speakers)
  useEffect(() => {
    if (!remoteAudioRef.current) return;
    return registerMediaElementForOutput(remoteAudioRef.current);
  }, [activeCall?.id]);

  // Attach remote stream to both hidden <audio> (unmuted routed voice) and visible <video> (muted visual frames)
  useEffect(() => {
    const audioEl = remoteAudioRef.current;
    if (audioEl) {
      if (remoteStream && audioEl.srcObject !== remoteStream) {
        audioEl.srcObject = remoteStream;
      }
      if (remoteStream) {
        // Apply call volume scaling (capped at 1.0 on element; Web Audio studio stays 300%)
        audioEl.volume = Math.min(1, Math.max(0, masterGain));
        void audioEl.play().catch(() => {});
      }
    }
    const videoEl = remoteVideoRef.current;
    if (videoEl) {
      if (remoteStream && videoEl.srcObject !== remoteStream) {
        videoEl.srcObject = remoteStream;
      }
      if (remoteStream) {
        void videoEl.play().catch(() => {});
      }
    }
  }, [masterGain, minimized, remoteStream]);

  // Attach local self-view camera stream
  useEffect(() => {
    const localEl = localVideoRef.current;
    if (!localEl) return;
    if (localStream && localEl.srcObject !== localStream) {
      localEl.srcObject = localStream;
    }
    if (localStream) {
      void localEl.play().catch(() => {});
    }
  }, [localStream, minimized, cameraOff]);

  const activeOutputDevice = useMemo(() => {
    if (!outputState) return null;
    return (
      outputState.devices.find((d) => d.deviceId === outputState.selectedSinkId) ||
      outputState.devices.find((d) => d.isDefault) ||
      outputState.devices[0] ||
      null
    );
  }, [outputState]);

  const hasRemoteVideo = Boolean(
    remoteStream &&
      remoteStream.getVideoTracks().some((t) => t.readyState === 'live') &&
      !remoteCameraOff
  );
  const hasLocalVideo = Boolean(
    localStream && localStream.getVideoTracks().some((t) => t.enabled) && !cameraOff
  );

  const statusText = useMemo(() => {
    if (endedReason) return endedReason;
    if (callPhase === 'outgoing') return 'Calling…';
    if (callPhase === 'connecting') return 'Connecting audio & video…';
    if (callPhase === 'connected') return formatCallDuration(callDurationSec);
    return 'Ringing…';
  }, [callDurationSec, callPhase, endedReason]);

  const gainPct = Math.round(masterGain * 100);

  return (
    <>
      {/* Hidden persistent audio sink ensures remote voice stays connected when minimized or audio-only */}
      {remoteStream && (
        <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
      )}

      {/* Non-blocking Error Notification Pill */}
      {callError && (
        <div
          role="alert"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[95] max-w-md w-[calc(100%-2rem)] rounded-xl border border-rose-500/40 bg-[#13161B]/95 backdrop-blur-md px-4 py-3 shadow-2xl flex items-start justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-xs text-rose-200">
            <PhoneOff className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{callError}</span>
          </div>
          <button
            type="button"
            onClick={onClearError}
            aria-label="Dismiss call notice"
            className="p-1 rounded-lg text-slate-400 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* WhatsApp-Style Incoming Call Floating Card */}
      {incomingCall && !activeCall && (
        <div
          role="dialog"
          aria-label="Incoming voice or video call"
          className="fixed top-4 right-4 left-4 sm:left-auto sm:w-[390px] z-[90] rounded-2xl border border-emerald-500/45 bg-[#0F1419]/95 backdrop-blur-xl p-4 shadow-[0_20px_60px_rgba(0,0,0,0.75)] space-y-4 animate-in fade-in slide-in-from-top-4 duration-200"
        >
          <div className="flex items-center justify-between gap-2 text-[11px] text-emerald-400 font-semibold">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              <PhoneIncoming className="w-3.5 h-3.5" />
              <span>
                Incoming SoundDeck {incomingCall.callType === 'video' ? 'Video' : 'Voice'} Call
              </span>
            </span>
            <span className="inline-flex items-center gap-1 text-slate-400 font-normal">
              <ShieldCheck className="w-3 h-3 text-emerald-400" />
              Direct P2P
            </span>
          </div>

          <div className="flex items-center gap-3.5">
            <div className="relative shrink-0">
              <div className="w-14 h-14 rounded-full bg-[#1B2028] border-2 border-emerald-400/70 overflow-hidden flex items-center justify-center text-lg font-bold text-amber-300">
                {incomingCall.callerAvatar ? (
                  <img
                    src={incomingCall.callerAvatar}
                    alt={incomingCall.callerName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  incomingCall.callerName.slice(0, 1).toUpperCase()
                )}
              </div>
              <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center border-2 border-[#0F1419]">
                {incomingCall.callType === 'video' ? (
                  <Video className="w-2.5 h-2.5" />
                ) : (
                  <Phone className="w-2.5 h-2.5" />
                )}
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-base font-bold text-white truncate">
                {incomingCall.callerName}
              </div>
              <div className="text-xs text-slate-400 truncate">
                {incomingCall.callerHandle || '@creator'} · Tap Accept to talk live
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void onDeclineIncoming()}
              className="min-h-[44px] flex-1 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              <PhoneOff className="w-4 h-4" />
              <span>Decline</span>
            </button>
            <button
              type="button"
              onClick={() => void onAcceptIncoming(false)}
              className="min-h-[44px] flex-1 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Phone className="w-4 h-4" />
              <span>Audio</span>
            </button>
            {incomingCall.callType === 'video' && (
              <button
                type="button"
                onClick={() => void onAcceptIncoming(true)}
                className="min-h-[44px] flex-1 px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
              >
                <Video className="w-4 h-4" />
                <span>Video</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Active Call UI — Minimized Floating Pill */}
      {activeCall && remoteParticipant && minimized && (
        <div
          role="region"
          aria-label="Active call mini dock"
          className="fixed bottom-20 right-4 z-[85] w-[300px] sm:w-[330px] rounded-2xl border border-emerald-500/40 bg-[#0F1419]/95 backdrop-blur-xl p-3 shadow-2xl flex items-center justify-between gap-2.5"
        >
          <button
            type="button"
            onClick={() => setMinimized(false)}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
          >
            <div className="relative w-10 h-10 rounded-full bg-[#1B2028] border border-emerald-400/60 overflow-hidden flex items-center justify-center text-sm font-bold text-amber-300 shrink-0">
              {remoteParticipant.avatar ? (
                <img
                  src={remoteParticipant.avatar}
                  alt={remoteParticipant.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                remoteParticipant.name.slice(0, 1).toUpperCase()
              )}
              <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 border border-[#0F1419]" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white truncate">
                {remoteParticipant.name}
              </div>
              <div className="text-[11px] font-mono text-emerald-400 tabular-nums truncate">
                {statusText}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void onToggleMic()}
              aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
              className={`p-2 rounded-xl border text-xs transition-colors ${
                micMuted
                  ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                  : 'bg-[#181E27] border-[#293241] text-slate-200 hover:text-white'
              }`}
            >
              {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setMinimized(false)}
              aria-label="Expand call screen"
              className="p-2 rounded-xl bg-[#181E27] border border-[#293241] text-slate-200 hover:text-white"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void onEndCall()}
              aria-label="End call"
              className="p-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white"
            >
              <PhoneOff className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Active Call UI — Full WhatsApp-Style Voice & Video Stage */}
      {activeCall && remoteParticipant && !minimized && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Call with ${remoteParticipant.name}`}
          className="fixed inset-0 z-[85] bg-black/80 backdrop-blur-md flex items-center justify-center p-0 sm:p-4"
        >
          <div className="relative w-full h-full sm:max-w-3xl sm:h-[min(86vh,720px)] sm:rounded-3xl overflow-hidden border-0 sm:border border-[#26303D] bg-gradient-to-b from-[#0C141A] via-[#0B0F14] to-[#080B0F] shadow-2xl flex flex-col justify-between">
            {/* Remote Video Layer */}
            {hasRemoteVideo && (
              <video
                ref={remoteVideoRef}
                autoPlay
                muted
                playsInline
                className="absolute inset-0 w-full h-full object-cover"
              />
            )}

            {/* Ambient Gradient Scrim */}
            <div
              className={`absolute inset-0 pointer-events-none ${
                hasRemoteVideo
                  ? 'bg-gradient-to-b from-black/65 via-transparent to-black/80'
                  : 'bg-[radial-gradient(circle_at_center,rgba(16,185,129,0.14),transparent_62%)]'
              }`}
            />

            {/* Top WhatsApp-Style Call Header */}
            <header className="relative z-10 px-4 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/45 border border-white/10 backdrop-blur-md text-[11px] text-emerald-300">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>End-to-End WebRTC</span>
                <span className="text-white/30">·</span>
                <span className="font-mono text-white tabular-nums">{statusText}</span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMinimized(true)}
                  aria-label="Minimize call"
                  className="p-2.5 rounded-full bg-black/45 hover:bg-black/65 border border-white/10 text-slate-200 transition-colors"
                  title="Minimize call to floating bubble"
                >
                  <Minimize2 className="w-4 h-4" />
                </button>
              </div>
            </header>

            {/* Center Participant Stage (Shown for Voice Calls or when Remote Camera is Off) */}
            <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 text-center pointer-events-none">
              {!hasRemoteVideo && (
                <div className="space-y-4">
                  <div className="relative mx-auto w-28 h-28 sm:w-32 sm:h-32">
                    {callPhase === 'connected' && (
                      <span className="absolute -inset-3 rounded-full border border-emerald-400/35 animate-ping" />
                    )}
                    {callPhase === 'outgoing' && (
                      <span className="absolute -inset-2 rounded-full border border-amber-400/35 animate-pulse" />
                    )}
                    <div className="relative w-full h-full rounded-full bg-[#151C24] border-2 border-emerald-400/60 overflow-hidden flex items-center justify-center text-3xl font-bold text-amber-300 shadow-2xl">
                      {remoteParticipant.avatar ? (
                        <img
                          src={remoteParticipant.avatar}
                          alt={remoteParticipant.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        remoteParticipant.name.slice(0, 1).toUpperCase()
                      )}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                      {remoteParticipant.name}
                    </h2>
                    <p className="text-xs text-slate-400">
                      {remoteParticipant.handle || 'SoundDeck Creator'}
                    </p>
                    <p className="text-sm font-medium text-emerald-400 font-mono tabular-nums pt-1">
                      {statusText}
                    </p>
                    {remoteMuted && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/20 border border-rose-500/40 text-[11px] text-rose-200 mt-1">
                        <MicOff className="w-3 h-3" />
                        <span>{remoteParticipant.name.split(' ')[0]} muted mic</span>
                      </span>
                    )}
                  </div>
                </div>
              )}

              {hasRemoteVideo && (
                <div className="mt-auto mb-4 px-3 py-1.5 rounded-full bg-black/50 backdrop-blur-md border border-white/10 text-xs text-white flex items-center gap-2">
                  <span className="font-semibold">{remoteParticipant.name}</span>
                  {remoteMuted && (
                    <span className="inline-flex items-center gap-1 text-rose-300 text-[11px]">
                      <MicOff className="w-3 h-3" /> Muted
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Local Self-View Picture-in-Picture Camera Preview */}
            {hasLocalVideo && (
              <div className="absolute top-16 right-4 z-20 w-28 h-40 sm:w-36 sm:h-48 rounded-2xl overflow-hidden border-2 border-white/20 bg-black shadow-2xl">
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`w-full h-full object-cover ${
                    facingMode === 'user' ? 'scale-x-[-1]' : ''
                  }`}
                />
                <button
                  type="button"
                  onClick={() => void onSwitchCamera()}
                  aria-label="Flip local camera"
                  className="absolute bottom-1.5 right-1.5 p-1.5 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15"
                  title="Flip Front / Back Camera"
                >
                  <SwitchCamera className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Quick Output & Volume Drawer inside Call */}
            {outputPickerOpen && outputState && (
              <div className="relative z-30 mx-4 mb-2 rounded-2xl border border-[#2A3342] bg-[#10161D]/95 backdrop-blur-xl p-3.5 shadow-2xl space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-white">
                      Call Speaker, Bluetooth &amp; Volume Boost
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Route call sound to Bluetooth, wired headset, or speakers
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void refreshAudioOutputDevices()}
                      className="p-1.5 rounded-lg bg-[#1A212B] hover:bg-[#232D3B] text-slate-300"
                      title="Refresh speakers"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setOutputPickerOpen(false)}
                      className="p-1.5 rounded-lg bg-[#1A212B] hover:bg-[#232D3B] text-slate-300"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Master Volume up to 300% inside Call */}
                <div className="rounded-xl bg-[#0B0E13] border border-[#232A35] px-3 py-2 flex items-center gap-2.5">
                  <Volume2 className="w-4 h-4 text-amber-400 shrink-0" />
                  <input
                    type="range"
                    min={0}
                    max={3.0}
                    step={0.05}
                    value={masterGain}
                    onChange={(e) => onChangeMasterGain(Number(e.target.value))}
                    aria-label="Call and Master Volume up to 300%"
                    className="flex-1 h-1.5 accent-amber-400 cursor-pointer"
                  />
                  <span
                    className={`text-xs font-mono font-bold tabular-nums w-11 text-right ${
                      gainPct > 100 ? 'text-amber-300' : 'text-slate-200'
                    }`}
                  >
                    {gainPct}%
                  </span>
                </div>

                <div className="max-h-40 overflow-y-auto space-y-1">
                  {outputState.devices.map((device) => {
                    const isSelected =
                      outputState.selectedSinkId === device.deviceId ||
                      (!outputState.selectedSinkId && device.isDefault);
                    return (
                      <button
                        key={device.deviceId || device.label}
                        type="button"
                        onClick={() => {
                          void setAudioOutputDevice(device.deviceId);
                        }}
                        className={`w-full px-2.5 py-2 rounded-xl text-left flex items-center gap-2.5 text-xs transition-colors ${
                          isSelected
                            ? 'bg-emerald-500/20 border border-emerald-500/45 text-emerald-200'
                            : 'bg-[#0B0E13] hover:bg-[#19202B] border border-transparent text-slate-200'
                        }`}
                      >
                        <OutputDeviceIcon kind={device.kind} className="w-4 h-4 shrink-0" />
                        <span className="flex-1 truncate">{device.label}</span>
                        {isSelected && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={outputState.busy}
                  onClick={() => void promptAndSelectAudioOutputDevice()}
                  className="w-full py-2 rounded-xl bg-[#1A222D] hover:bg-[#222C3A] border border-[#2D3848] text-xs font-medium text-cyan-300"
                >
                  {outputState.busy
                    ? 'Detecting connected outputs…'
                    : 'Connect / Detect Bluetooth or Wired Headset'}
                </button>
              </div>
            )}

            {/* Bottom WhatsApp-Style Rounded Control Dock */}
            <footer className="relative z-20 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">
              <div className="max-w-md mx-auto rounded-3xl bg-[#141B22]/90 backdrop-blur-xl border border-white/10 px-4 py-3 flex items-center justify-around gap-2 shadow-2xl">
                {/* Speaker / Bluetooth / Output Switcher */}
                <button
                  type="button"
                  onClick={() => setOutputPickerOpen((prev) => !prev)}
                  className={`flex flex-col items-center gap-1 p-2 rounded-2xl transition-colors ${
                    outputPickerOpen
                      ? 'bg-emerald-500/25 text-emerald-300'
                      : 'text-slate-200 hover:bg-white/10'
                  }`}
                  title={activeOutputDevice ? activeOutputDevice.label : 'Speaker / Bluetooth'}
                >
                  <OutputDeviceIcon
                    kind={activeOutputDevice?.kind || 'speaker'}
                    className="w-5 h-5"
                  />
                  <span className="text-[10px] font-medium">Speaker</span>
                </button>

                {/* Camera Toggle */}
                <button
                  type="button"
                  onClick={() => void onToggleCamera()}
                  className={`flex flex-col items-center gap-1 p-2 rounded-2xl transition-colors ${
                    cameraOff
                      ? 'bg-white/10 text-slate-300'
                      : 'bg-cyan-500/20 text-cyan-300 hover:bg-cyan-500/30'
                  }`}
                  title={cameraOff ? 'Turn camera on' : 'Turn camera off'}
                >
                  {cameraOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                  <span className="text-[10px] font-medium">
                    {cameraOff ? 'Cam Off' : 'Video'}
                  </span>
                </button>

                {/* Flip Camera (when camera active) */}
                {!cameraOff && (
                  <button
                    type="button"
                    onClick={() => void onSwitchCamera()}
                    className="flex flex-col items-center gap-1 p-2 rounded-2xl text-slate-200 hover:bg-white/10 transition-colors"
                    title="Flip camera"
                  >
                    <SwitchCamera className="w-5 h-5" />
                    <span className="text-[10px] font-medium">Flip</span>
                  </button>
                )}

                {/* Mute Mic */}
                <button
                  type="button"
                  onClick={() => void onToggleMic()}
                  className={`flex flex-col items-center gap-1 p-2 rounded-2xl transition-colors ${
                    micMuted
                      ? 'bg-rose-500/25 text-rose-300'
                      : 'text-slate-200 hover:bg-white/10'
                  }`}
                  title={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                >
                  {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                  <span className="text-[10px] font-medium">
                    {micMuted ? 'Muted' : 'Mute'}
                  </span>
                </button>

                {/* End Call */}
                <button
                  type="button"
                  onClick={() => void onEndCall()}
                  aria-label="End call"
                  className="w-14 h-12 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg transition-transform active:scale-95"
                  title="End Call"
                >
                  <PhoneOff className="w-5 h-5" />
                </button>
              </div>
            </footer>
          </div>
        </div>
      )}
    </>
  );
}
