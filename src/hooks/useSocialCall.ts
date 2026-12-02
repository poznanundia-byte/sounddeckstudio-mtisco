import { useCallback, useEffect, useRef, useState } from 'react';
import type { Unsubscribe } from 'firebase/firestore';
import { setAudioOutputDevice } from '../audio/audioOutputManager';
import {
  addSocialCallCandidate,
  createSocialCallDoc,
  isCallableUserId,
  playCallConnectedChime,
  playCallEndedTone,
  startIncomingRingtone,
  startOutgoingDialtone,
  stopCallTones,
  subscribeCallCandidates,
  subscribeCallDocument,
  subscribeIncomingCallsForUser,
  updateSocialCallDoc,
  type SocialCallRecord,
  type SocialCallType,
} from '../services/webrtcCallService';

export type SocialCallPhase =
  | 'idle'
  | 'outgoing'
  | 'incoming'
  | 'connecting'
  | 'connected'
  | 'ended';

export type CallCameraFacing = 'user' | 'environment';

export interface CallTargetParticipant {
  uid: string;
  name: string;
  handle?: string;
  avatar?: string;
}

interface UseSocialCallOptions {
  userId?: string;
  displayName: string;
  handle: string;
  avatarUrl?: string;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ],
};

const RING_TIMEOUT_MS = 45_000;

export function useSocialCall({
  userId,
  displayName,
  handle,
  avatarUrl,
}: UseSocialCallOptions) {
  const [activeCall, setActiveCall] = useState<SocialCallRecord | null>(null);
  const [incomingCall, setIncomingCall] = useState<SocialCallRecord | null>(null);
  const [callPhase, setCallPhase] = useState<SocialCallPhase>('idle');
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [facingMode, setFacingMode] = useState<CallCameraFacing>('user');
  const [callDurationSec, setCallDurationSec] = useState(0);
  const [callError, setCallError] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<RTCPeerConnectionState | 'new'>('new');
  const [endedReason, setEndedReason] = useState<string | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const activeCallRef = useRef<SocialCallRecord | null>(null);
  const incomingCallRef = useRef<SocialCallRecord | null>(null);
  const callDocUnsubRef = useRef<Unsubscribe | null>(null);
  const candidatesUnsubRef = useRef<Unsubscribe | null>(null);
  const ringTimeoutRef = useRef<number | null>(null);
  const endedDismissTimerRef = useRef<number | null>(null);
  const remoteAnswerAppliedRef = useRef(false);
  const remoteOfferVersionRef = useRef<string | null>(null);
  const processedCandidateIdsRef = useRef<Set<string>>(new Set());
  const pendingRemoteIceRef = useRef<RTCIceCandidateInit[]>([]);
  const callConnectedChimePlayedRef = useRef(false);
  const userIdRef = useRef(userId);

  useEffect(() => {
    userIdRef.current = userId;
  }, [userId]);

  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

  useEffect(() => {
    incomingCallRef.current = incomingCall;
  }, [incomingCall]);

  const stopLocalMedia = useCallback(() => {
    const stream = localStreamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
    }
    localStreamRef.current = null;
    setLocalStream(null);
  }, []);

  const teardownPeerAndSubscriptions = useCallback(() => {
    stopCallTones();
    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
    if (callDocUnsubRef.current) {
      callDocUnsubRef.current();
      callDocUnsubRef.current = null;
    }
    if (candidatesUnsubRef.current) {
      candidatesUnsubRef.current();
      candidatesUnsubRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    stopLocalMedia();
    remoteStreamRef.current = null;
    setRemoteStream(null);
    setConnectionState('new');
    remoteAnswerAppliedRef.current = false;
    remoteOfferVersionRef.current = null;
    processedCandidateIdsRef.current.clear();
    pendingRemoteIceRef.current = [];
    callConnectedChimePlayedRef.current = false;
  }, [stopLocalMedia]);

  const showEndedBriefly = useCallback((reason: string) => {
    playCallEndedTone();
    setEndedReason(reason);
    setCallPhase('ended');
    if (endedDismissTimerRef.current !== null) {
      window.clearTimeout(endedDismissTimerRef.current);
    }
    endedDismissTimerRef.current = window.setTimeout(() => {
      endedDismissTimerRef.current = null;
      setActiveCall(null);
      setEndedReason(null);
      setCallDurationSec(0);
      setCallPhase((prev) => (prev === 'ended' ? 'idle' : prev));
    }, 2200);
  }, []);

  // Call duration clock while connected
  useEffect(() => {
    if (callPhase !== 'connected') return;
    const startedAt = activeCall?.startedAtMs || Date.now();
    const tick = () => {
      setCallDurationSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [activeCall?.startedAtMs, callPhase]);

  const acquireCallMedia = useCallback(
    async (withVideo: boolean, facing: CallCameraFacing = 'user'): Promise<MediaStream | null> => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCallError('Microphone/camera access is unavailable in this browser.');
        return null;
      }
      try {
        let stream: MediaStream;
        if (withVideo) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
              video: {
                facingMode: { ideal: facing },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
            });
          } catch {
            // Fallback to audio-only if camera hardware is missing or blocked
            stream = await navigator.mediaDevices.getUserMedia({
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
              video: false,
            });
          }
        } else {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video: false,
          });
        }
        return stream;
      } catch (err) {
        const msg =
          err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')
            ? 'Microphone or camera permission was denied. Allow access to make calls.'
            : err instanceof Error
            ? err.message
            : 'Unable to access microphone/camera for call.';
        setCallError(msg);
        return null;
      }
    },
    []
  );

  const createConfiguredPeerConnection = useCallback(
    (callId: string, participants: [string, string], senderId: string, localMedia: MediaStream) => {
      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;

      const remote = new MediaStream();
      remoteStreamRef.current = remote;
      setRemoteStream(remote);

      localMedia.getTracks().forEach((track) => {
        pc.addTrack(track, localMedia);
      });

      pc.ontrack = (event) => {
        const targetRemote = remoteStreamRef.current || new MediaStream();
        if (event.streams && event.streams[0]) {
          event.streams[0].getTracks().forEach((t) => {
            if (!targetRemote.getTracks().some((existing) => existing.id === t.id)) {
              targetRemote.addTrack(t);
            }
          });
        } else if (!targetRemote.getTracks().some((existing) => existing.id === event.track.id)) {
          targetRemote.addTrack(event.track);
        }
        const refreshed = new MediaStream(targetRemote.getTracks());
        remoteStreamRef.current = refreshed;
        setRemoteStream(refreshed);

        if (!callConnectedChimePlayedRef.current) {
          callConnectedChimePlayedRef.current = true;
          playCallConnectedChime();
        }
        setCallPhase('connected');
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void addSocialCallCandidate(callId, {
            senderId,
            participants,
            candidateInit: event.candidate.toJSON(),
          }).catch(() => {});
        }
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        setConnectionState(state);
        if (state === 'connected') {
          if (!callConnectedChimePlayedRef.current) {
            callConnectedChimePlayedRef.current = true;
            playCallConnectedChime();
          }
          setCallPhase('connected');
        } else if (state === 'disconnected' || state === 'connecting') {
          setCallPhase((prev) => (prev === 'idle' || prev === 'ended' ? prev : 'connecting'));
        } else if (state === 'failed') {
          setCallError('Call connection lost due to network restrictions.');
          teardownPeerAndSubscriptions();
          showEndedBriefly('Connection lost');
        }
      };

      return pc;
    },
    [showEndedBriefly, teardownPeerAndSubscriptions]
  );

  const attachCallSignalingListeners = useCallback(
    (callId: string, myUid: string, participants: [string, string]) => {
      if (callDocUnsubRef.current) {
        callDocUnsubRef.current();
      }
      if (candidatesUnsubRef.current) {
        candidatesUnsubRef.current();
      }

      callDocUnsubRef.current = subscribeCallDocument(callId, async (latest) => {
        if (!latest) {
          teardownPeerAndSubscriptions();
          showEndedBriefly('Call ended');
          return;
        }
        setActiveCall(latest);

        const amCaller = latest.callerId === myUid;

        // Handle terminal transitions initiated by the remote side
        if (latest.status === 'declined') {
          teardownPeerAndSubscriptions();
          showEndedBriefly(`${amCaller ? latest.calleeName : latest.callerName} declined`);
          return;
        }
        if (latest.status === 'missed') {
          teardownPeerAndSubscriptions();
          showEndedBriefly('No answer');
          return;
        }
        if (latest.status === 'ended') {
          teardownPeerAndSubscriptions();
          showEndedBriefly('Call ended');
          return;
        }

        // Caller receives callee's SDP answer when accepted
        if (
          amCaller &&
          latest.status === 'accepted' &&
          latest.answerSdp &&
          pcRef.current &&
          !remoteAnswerAppliedRef.current
        ) {
          remoteAnswerAppliedRef.current = true;
          stopCallTones();
          if (ringTimeoutRef.current !== null) {
            window.clearTimeout(ringTimeoutRef.current);
            ringTimeoutRef.current = null;
          }
          try {
            await pcRef.current.setRemoteDescription(
              new RTCSessionDescription({ type: 'answer', sdp: latest.answerSdp })
            );
            for (const queuedIce of pendingRemoteIceRef.current) {
              try {
                await pcRef.current.addIceCandidate(new RTCIceCandidate(queuedIce));
              } catch {
                // ignore stale candidate
              }
            }
            pendingRemoteIceRef.current = [];
            setCallPhase((prev) => (prev === 'connected' ? 'connected' : 'connecting'));
          } catch (err) {
            setCallError(
              err instanceof Error ? err.message : 'Failed to negotiate WebRTC call answer.'
            );
          }
        }

        // Handle mid-call camera renegotiation if remote upgrades audio -> video
        if (
          !amCaller &&
          latest.status === 'accepted' &&
          latest.offerSdp &&
          remoteOfferVersionRef.current &&
          latest.offerSdp !== remoteOfferVersionRef.current &&
          pcRef.current
        ) {
          remoteOfferVersionRef.current = latest.offerSdp;
          try {
            await pcRef.current.setRemoteDescription(
              new RTCSessionDescription({ type: 'offer', sdp: latest.offerSdp })
            );
            const updatedAnswer = await pcRef.current.createAnswer();
            await pcRef.current.setLocalDescription(updatedAnswer);
            if (updatedAnswer.sdp) {
              await updateSocialCallDoc(callId, {
                answerType: 'answer',
                answerSdp: updatedAnswer.sdp,
              });
            }
          } catch {
            // ignore transient renegotiation conflict
          }
        }
      });

      candidatesUnsubRef.current = subscribeCallCandidates(callId, myUid, async (items) => {
        const pc = pcRef.current;
        if (!pc) return;
        for (const item of items) {
          if (item.senderId === myUid) continue;
          if (processedCandidateIdsRef.current.has(item.id)) continue;
          processedCandidateIdsRef.current.add(item.id);

          const candidateInit: RTCIceCandidateInit = {
            candidate: item.candidate,
            sdpMid: item.sdpMid ?? null,
            sdpMLineIndex: item.sdpMLineIndex ?? null,
          };

          if (pc.remoteDescription) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(candidateInit));
            } catch {
              // ignore incompatible ICE candidate
            }
          } else {
            pendingRemoteIceRef.current.push(candidateInit);
          }
        }
      });

      void participants;
    },
    [showEndedBriefly, teardownPeerAndSubscriptions]
  );

  // Global listener for incoming calls targeting the signed-in user
  useEffect(() => {
    if (!userId || !isCallableUserId(userId)) {
      setIncomingCall(null);
      return;
    }

    const unsub = subscribeIncomingCallsForUser(userId, (calls) => {
      const activeId = activeCallRef.current?.id;
      const candidateIncoming = calls.find((c) => c.id !== activeId) || null;

      if (activeCallRef.current && candidateIncoming) {
        // Busy on another call — gently decline overlapping call
        void updateSocialCallDoc(candidateIncoming.id, {
          status: 'declined',
          endedBy: userId,
          endedAtMs: Date.now(),
        }).catch(() => {});
        return;
      }

      if (candidateIncoming) {
        setIncomingCall(candidateIncoming);
        startIncomingRingtone();
      } else {
        setIncomingCall(null);
        if (!activeCallRef.current) {
          stopCallTones();
        }
      }
    });

    return () => {
      unsub();
    };
  }, [userId]);

  const startCall = useCallback(
    async (target: CallTargetParticipant, callType: SocialCallType): Promise<boolean> => {
      setCallError(null);
      if (endedDismissTimerRef.current !== null) {
        window.clearTimeout(endedDismissTimerRef.current);
        endedDismissTimerRef.current = null;
      }

      if (!userId || !isCallableUserId(userId)) {
        setCallError('Sign in to your SoundDeck account to make live audio and video calls.');
        return false;
      }
      if (!isCallableUserId(target.uid)) {
        setCallError(
          `${target.name} is a featured showcase profile. Live calls work with any signed-in SoundDeck creator or friend.`
        );
        return false;
      }
      if (target.uid === userId) {
        setCallError('Pick another member in Direct Messages or People to start a call.');
        return false;
      }
      if (activeCallRef.current) {
        setCallError('Finish your current call before starting a new one.');
        return false;
      }

      const stream = await acquireCallMedia(callType === 'video', facingMode);
      if (!stream) return false;

      const hasVideoTrack = stream.getVideoTracks().length > 0;
      const effectiveType: SocialCallType = callType === 'video' && hasVideoTrack ? 'video' : 'audio';

      localStreamRef.current = stream;
      setLocalStream(stream);
      setMicMuted(false);
      setCameraOff(effectiveType === 'audio');
      setCallDurationSec(0);
      setEndedReason(null);

      // Placeholder pc until callId is returned, create offer right away
      const tempPc = new RTCPeerConnection(RTC_CONFIG);
      stream.getTracks().forEach((t) => tempPc.addTrack(t, stream));
      const offer = await tempPc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: effectiveType === 'video',
      });
      await tempPc.setLocalDescription(offer);
      const offerSdp = offer.sdp || '';
      try {
        tempPc.close();
      } catch {
        // ignore
      }

      if (!offerSdp) {
        stopLocalMedia();
        setCallError('Could not initialize WebRTC call offer.');
        return false;
      }

      try {
        const { callId, participants } = await createSocialCallDoc({
          callerId: userId,
          callerName: displayName,
          callerHandle: handle,
          callerAvatar: avatarUrl,
          calleeId: target.uid,
          calleeName: target.name,
          calleeHandle: target.handle,
          calleeAvatar: target.avatar,
          callType: effectiveType,
          offerSdp,
          callerMuted: false,
          callerCameraOff: effectiveType === 'audio',
        });

        const initialCallRecord: SocialCallRecord = {
          id: callId,
          callerId: userId,
          callerName: displayName,
          callerHandle: handle,
          callerAvatar: avatarUrl,
          calleeId: target.uid,
          calleeName: target.name,
          calleeHandle: target.handle,
          calleeAvatar: target.avatar,
          participants,
          callType: effectiveType,
          status: 'ringing',
          offerType: 'offer',
          offerSdp,
          callerMuted: false,
          callerCameraOff: effectiveType === 'audio',
          calleeMuted: false,
          calleeCameraOff: effectiveType === 'audio',
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
        };

        setActiveCall(initialCallRecord);
        setCallPhase('outgoing');
        startOutgoingDialtone();

        const livePc = createConfiguredPeerConnection(callId, participants, userId, stream);
        const liveOffer = await livePc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: effectiveType === 'video',
        });
        await livePc.setLocalDescription(liveOffer);

        if (liveOffer.sdp && liveOffer.sdp !== offerSdp) {
          await updateSocialCallDoc(callId, {
            offerType: 'offer',
            offerSdp: liveOffer.sdp,
          });
        }

        attachCallSignalingListeners(callId, userId, participants);

        ringTimeoutRef.current = window.setTimeout(() => {
          const current = activeCallRef.current;
          if (current && current.id === callId && current.status === 'ringing') {
            void updateSocialCallDoc(callId, {
              status: 'missed',
              endedBy: userId,
              endedAtMs: Date.now(),
            });
            teardownPeerAndSubscriptions();
            showEndedBriefly('No answer');
          }
        }, RING_TIMEOUT_MS);

        return true;
      } catch (err) {
        teardownPeerAndSubscriptions();
        setCallError(err instanceof Error ? err.message : 'Unable to start call.');
        return false;
      }
    },
    [
      acquireCallMedia,
      attachCallSignalingListeners,
      avatarUrl,
      createConfiguredPeerConnection,
      displayName,
      facingMode,
      handle,
      showEndedBriefly,
      stopLocalMedia,
      teardownPeerAndSubscriptions,
      userId,
    ]
  );

  const acceptIncomingCall = useCallback(
    async (asVideo?: boolean) => {
      const targetCall = incomingCallRef.current;
      const myUid = userIdRef.current;
      if (!targetCall || !myUid) return;

      stopCallTones();
      setCallError(null);
      if (endedDismissTimerRef.current !== null) {
        window.clearTimeout(endedDismissTimerRef.current);
        endedDismissTimerRef.current = null;
      }

      const wantVideo = asVideo !== undefined ? asVideo : targetCall.callType === 'video';
      const stream = await acquireCallMedia(wantVideo, facingMode);
      if (!stream) {
        return;
      }

      const hasVideoTrack = stream.getVideoTracks().length > 0;
      const effectiveCameraOff = !(wantVideo && hasVideoTrack);

      setIncomingCall(null);
      localStreamRef.current = stream;
      setLocalStream(stream);
      setMicMuted(false);
      setCameraOff(effectiveCameraOff);
      setCallDurationSec(0);
      setEndedReason(null);
      setActiveCall(targetCall);
      setCallPhase('connecting');

      try {
        const pc = createConfiguredPeerConnection(
          targetCall.id,
          targetCall.participants,
          myUid,
          stream
        );

        if (targetCall.offerSdp) {
          remoteOfferVersionRef.current = targetCall.offerSdp;
          await pc.setRemoteDescription(
            new RTCSessionDescription({ type: 'offer', sdp: targetCall.offerSdp })
          );
        }

        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);

        const startedAtMs = Date.now();
        await updateSocialCallDoc(targetCall.id, {
          status: 'accepted',
          callType: wantVideo && hasVideoTrack ? 'video' : targetCall.callType,
          answerType: 'answer',
          answerSdp: answer.sdp || '',
          calleeMuted: false,
          calleeCameraOff: effectiveCameraOff,
          startedAtMs,
        });

        attachCallSignalingListeners(targetCall.id, myUid, targetCall.participants);
      } catch (err) {
        teardownPeerAndSubscriptions();
        setCallError(err instanceof Error ? err.message : 'Could not join call.');
        setCallPhase('idle');
        setActiveCall(null);
      }
    },
    [
      acquireCallMedia,
      attachCallSignalingListeners,
      createConfiguredPeerConnection,
      facingMode,
      teardownPeerAndSubscriptions,
    ]
  );

  const declineIncomingCall = useCallback(async () => {
    const targetCall = incomingCallRef.current;
    const myUid = userIdRef.current;
    stopCallTones();
    setIncomingCall(null);
    if (!targetCall || !myUid) return;
    await updateSocialCallDoc(targetCall.id, {
      status: 'declined',
      endedBy: myUid,
      endedAtMs: Date.now(),
    }).catch(() => {});
  }, []);

  const endActiveCall = useCallback(async () => {
    const current = activeCallRef.current;
    const myUid = userIdRef.current;
    teardownPeerAndSubscriptions();
    if (current && myUid && !['declined', 'ended', 'missed'].includes(current.status)) {
      await updateSocialCallDoc(current.id, {
        status: current.status === 'ringing' && current.callerId === myUid ? 'ended' : 'ended',
        endedBy: myUid,
        endedAtMs: Date.now(),
      }).catch(() => {});
    }
    showEndedBriefly('Call ended');
  }, [showEndedBriefly, teardownPeerAndSubscriptions]);

  const toggleMic = useCallback(async () => {
    const stream = localStreamRef.current;
    const current = activeCallRef.current;
    const myUid = userIdRef.current;
    if (!stream) return;

    const nextMuted = !micMuted;
    stream.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setMicMuted(nextMuted);

    if (current && myUid && !['declined', 'ended', 'missed'].includes(current.status)) {
      const isCaller = current.callerId === myUid;
      await updateSocialCallDoc(
        current.id,
        isCaller ? { callerMuted: nextMuted } : { calleeMuted: nextMuted }
      ).catch(() => {});
    }
  }, [micMuted]);

  const toggleCamera = useCallback(async () => {
    const stream = localStreamRef.current;
    const current = activeCallRef.current;
    const myUid = userIdRef.current;
    if (!stream) return;

    const videoTracks = stream.getVideoTracks();
    const nextCameraOff = !cameraOff;

    if (videoTracks.length > 0) {
      videoTracks.forEach((track) => {
        track.enabled = !nextCameraOff;
      });
      setCameraOff(nextCameraOff);
    } else if (!nextCameraOff) {
      // Upgrading audio call camera on if hardware permits
      const extraStream = await acquireCallMedia(true, facingMode);
      if (!extraStream) return;
      const newVideoTrack = extraStream.getVideoTracks()[0];
      extraStream.getAudioTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // keep primary audio track
        }
      });
      if (!newVideoTrack) {
        setCallError('No camera detected on this device.');
        return;
      }
      stream.addTrack(newVideoTrack);
      setLocalStream(new MediaStream(stream.getTracks()));
      setCameraOff(false);
      if (pcRef.current) {
        const videoSender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(newVideoTrack).catch(() => {});
        } else {
          pcRef.current.addTrack(newVideoTrack, stream);
          if (current && myUid && current.callerId === myUid) {
            try {
              const reOffer = await pcRef.current.createOffer();
              await pcRef.current.setLocalDescription(reOffer);
              if (reOffer.sdp) {
                await updateSocialCallDoc(current.id, {
                  callType: 'video',
                  offerType: 'offer',
                  offerSdp: reOffer.sdp,
                });
              }
            } catch {
              // ignore renegotiation race
            }
          }
        }
      }
    }

    if (current && myUid && !['declined', 'ended', 'missed'].includes(current.status)) {
      const isCaller = current.callerId === myUid;
      await updateSocialCallDoc(
        current.id,
        isCaller
          ? { callerCameraOff: nextCameraOff }
          : { calleeCameraOff: nextCameraOff }
      ).catch(() => {});
    }
  }, [acquireCallMedia, cameraOff, facingMode]);

  const switchCameraFacing = useCallback(async () => {
    const stream = localStreamRef.current;
    if (!stream || cameraOff) return;
    const nextFacing: CallCameraFacing = facingMode === 'user' ? 'environment' : 'user';
    if (!navigator.mediaDevices?.getUserMedia) return;

    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: nextFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      const newVideoTrack = camStream.getVideoTracks()[0];
      if (!newVideoTrack) return;

      const oldTracks = stream.getVideoTracks();
      oldTracks.forEach((t) => {
        stream.removeTrack(t);
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      stream.addTrack(newVideoTrack);
      setLocalStream(new MediaStream(stream.getTracks()));
      setFacingMode(nextFacing);

      if (pcRef.current) {
        const videoSender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(newVideoTrack).catch(() => {});
        }
      }
    } catch {
      setCallError('Unable to switch camera on this device.');
    }
  }, [cameraOff, facingMode]);

  const switchAudioOutput = useCallback(async (sinkId: string) => {
    await setAudioOutputDevice(sinkId);
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (endedDismissTimerRef.current !== null) {
        window.clearTimeout(endedDismissTimerRef.current);
      }
      teardownPeerAndSubscriptions();
    };
  }, [teardownPeerAndSubscriptions]);

  const isCaller = Boolean(activeCall && userId && activeCall.callerId === userId);
  const remoteParticipant: CallTargetParticipant | null = activeCall
    ? isCaller
      ? {
          uid: activeCall.calleeId,
          name: activeCall.calleeName,
          handle: activeCall.calleeHandle,
          avatar: activeCall.calleeAvatar,
        }
      : {
          uid: activeCall.callerId,
          name: activeCall.callerName,
          handle: activeCall.callerHandle,
          avatar: activeCall.callerAvatar,
        }
    : null;

  const remoteMuted = activeCall
    ? Boolean(isCaller ? activeCall.calleeMuted : activeCall.callerMuted)
    : false;
  const remoteCameraOff = activeCall
    ? Boolean(isCaller ? activeCall.calleeCameraOff : activeCall.callerCameraOff)
    : false;

  return {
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
    clearCallError: () => setCallError(null),
    connectionState,
    isCaller,
    remoteParticipant,
    remoteMuted,
    remoteCameraOff,
    startCall,
    acceptIncomingCall,
    declineIncomingCall,
    endActiveCall,
    toggleMic,
    toggleCamera,
    switchCameraFacing,
    switchAudioOutput,
  };
}
