import { useCallback, useEffect, useRef, useState } from 'react';

export interface LivePlaylistTrack {
  id: string;
  title: string;
  artistName: string;
  genre: string;
  style: string;
  bpm: number;
  addedByPeerId: string;
  addedByUid: string;
  addedByName: string;
  upvoterIds: string[];
  upvotesCount: number;
  status: 'queued' | 'playing' | 'played';
  createdAtMs: number;
}

export interface LiveRoomSummary {
  roomId: string;
  hostPeerId: string;
  hostUid: string;
  hostName: string;
  hostHandle: string;
  hostAvatar?: string;
  title: string;
  category: string;
  hasAudio: boolean;
  hasVideo: boolean;
  viewerCount: number;
  startedAtMs: number;
  playlistTitle?: string;
  playlistQueue?: LivePlaylistTrack[];
  currentTrackId?: string | null;
  isPlayingPlaylist?: boolean;
}

export type ViewerConnectionState = 'idle' | 'connecting' | 'live' | 'reconnecting' | 'ended';
export type CameraFacingMode = 'user' | 'environment';
export type LiveReactionEmoji = '❤️' | '🔥' | '👏' | '🙌' | '🎉' | '⚡';

export const LIVE_REACTION_OPTIONS: { emoji: LiveReactionEmoji; label: string }[] = [
  { emoji: '❤️', label: 'Love' },
  { emoji: '🔥', label: 'Fire' },
  { emoji: '👏', label: 'Clap' },
  { emoji: '🙌', label: 'Hype' },
  { emoji: '🎉', label: 'Party' },
  { emoji: '⚡', label: 'Vibe' },
];

export interface LiveFloatingReaction {
  id: string;
  emoji: LiveReactionEmoji;
  senderPeerId: string;
  senderName: string;
  xPercent: number;
  driftPx: number;
  isOwn: boolean;
  createdAtMs: number;
}

interface UseWebRtcLiveStreamOptions {
  userId?: string;
  displayName: string;
  handle: string;
  avatarUrl?: string;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function generateClientPeerId(): string {
  const arr = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i++) {
      arr[i] = Math.floor(Math.random() * 256);
    }
  }
  return `peer_${Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function useWebRtcLiveStream({
  userId,
  displayName,
  handle,
  avatarUrl,
}: UseWebRtcLiveStreamOptions) {
  const peerIdRef = useRef<string>(generateClientPeerId());
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const heartbeatTimerRef = useRef<number | null>(null);
  const unmountedRef = useRef(false);

  // Signaling connection & room directory state
  const [wsConnected, setWsConnected] = useState(false);
  const [liveRooms, setLiveRooms] = useState<LiveRoomSummary[]>([]);

  // Broadcaster state
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const [hostedRoom, setHostedRoom] = useState<LiveRoomSummary | null>(null);
  const hostedRoomRef = useRef<LiveRoomSummary | null>(null);
  const [facingMode, setFacingMode] = useState<CameraFacingMode>('user');
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [startingPreview, setStartingPreview] = useState(false);
  const [goingLive, setGoingLive] = useState(false);

  // Per-viewer RTCPeerConnections maintained by broadcaster
  const hostViewerPcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const hostPendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());

  // Viewer state
  const [watchingRoom, setWatchingRoom] = useState<LiveRoomSummary | null>(null);
  const watchingRoomRef = useRef<LiveRoomSummary | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [viewerState, setViewerState] = useState<ViewerConnectionState>('idle');
  const viewerPcRef = useRef<RTCPeerConnection | null>(null);
  const viewerPendingIceRef = useRef<RTCIceCandidateInit[]>([]);

  // Live floating emoji reactions state
  const [floatingReactions, setFloatingReactions] = useState<LiveFloatingReaction[]>([]);
  const [totalReactionsCount, setTotalReactionsCount] = useState(0);
  const seenReactionIdsRef = useRef<Set<string>>(new Set());
  const reactionTimersRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    localStreamRef.current = localStream;
  }, [localStream]);

  useEffect(() => {
    hostedRoomRef.current = hostedRoom;
  }, [hostedRoom]);

  useEffect(() => {
    watchingRoomRef.current = watchingRoom;
  }, [watchingRoom]);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const closeAllHostViewerPcs = useCallback(() => {
    for (const pc of hostViewerPcsRef.current.values()) {
      try {
        pc.close();
      } catch {
        // ignore
      }
    }
    hostViewerPcsRef.current.clear();
    hostPendingIceRef.current.clear();
  }, []);

  const closeViewerPc = useCallback(() => {
    if (viewerPcRef.current) {
      try {
        viewerPcRef.current.close();
      } catch {
        // ignore
      }
      viewerPcRef.current = null;
    }
    viewerPendingIceRef.current = [];
    setRemoteStream(null);
  }, []);

  const clearFloatingReactions = useCallback(() => {
    for (const timerId of reactionTimersRef.current) {
      window.clearTimeout(timerId);
    }
    reactionTimersRef.current.clear();
    seenReactionIdsRef.current.clear();
    setFloatingReactions([]);
    setTotalReactionsCount(0);
  }, []);

  const spawnFloatingReaction = useCallback(
    (item: {
      id: string;
      emoji: LiveReactionEmoji;
      senderPeerId: string;
      senderName: string;
      xPercent?: number;
      createdAtMs?: number;
    }) => {
      if (seenReactionIdsRef.current.has(item.id)) return;
      seenReactionIdsRef.current.add(item.id);
      if (seenReactionIdsRef.current.size > 400) {
        const firstKey = seenReactionIdsRef.current.values().next().value;
        if (firstKey) seenReactionIdsRef.current.delete(firstKey);
      }

      const driftPx = Math.round((Math.random() - 0.5) * 44);
      const reactionObj: LiveFloatingReaction = {
        id: item.id,
        emoji: item.emoji,
        senderPeerId: item.senderPeerId,
        senderName: item.senderName,
        xPercent: typeof item.xPercent === 'number' ? item.xPercent : 6 + Math.floor(Math.random() * 22),
        driftPx,
        isOwn: item.senderPeerId === peerIdRef.current,
        createdAtMs: item.createdAtMs || Date.now(),
      };

      setTotalReactionsCount((prev) => prev + 1);
      setFloatingReactions((prev) => [...prev.slice(-34), reactionObj]);

      const timeoutId = window.setTimeout(() => {
        reactionTimersRef.current.delete(timeoutId);
        setFloatingReactions((prev) => prev.filter((r) => r.id !== reactionObj.id));
      }, 2700);
      reactionTimersRef.current.add(timeoutId);
    },
    []
  );

  const stopLocalMediaTracks = useCallback(() => {
    const stream = localStreamRef.current;
    if (stream) {
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
    }
    localStreamRef.current = null;
    setLocalStream(null);
    setIsScreenSharing(false);
  }, []);

  const replaceTracksOnActiveViewerPcs = useCallback((stream: MediaStream) => {
    const videoTrack = stream.getVideoTracks()[0] || null;
    const audioTrack = stream.getAudioTracks()[0] || null;
    for (const pc of hostViewerPcsRef.current.values()) {
      const senders = pc.getSenders();
      for (const sender of senders) {
        if (sender.track?.kind === 'video' && videoTrack) {
          void sender.replaceTrack(videoTrack).catch(() => {});
        } else if (sender.track?.kind === 'audio' && audioTrack) {
          void sender.replaceTrack(audioTrack).catch(() => {});
        }
      }
    }
  }, []);

  const createOfferForViewer = useCallback(
    async (roomId: string, viewerPeerId: string) => {
      const stream = localStreamRef.current;
      if (!stream) return;

      const existing = hostViewerPcsRef.current.get(viewerPeerId);
      if (existing) {
        try {
          existing.close();
        } catch {
          // ignore
        }
      }

      const pc = new RTCPeerConnection(RTC_CONFIG);
      hostViewerPcsRef.current.set(viewerPeerId, pc);
      hostPendingIceRef.current.set(viewerPeerId, []);

      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendWs({
            type: 'webrtc-ice',
            roomId,
            toPeerId: viewerPeerId,
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          if (hostViewerPcsRef.current.get(viewerPeerId) === pc) {
            hostViewerPcsRef.current.delete(viewerPeerId);
            hostPendingIceRef.current.delete(viewerPeerId);
          }
        }
      };

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendWs({
          type: 'webrtc-offer',
          roomId,
          toPeerId: viewerPeerId,
          sdp: { type: offer.type, sdp: offer.sdp || '' },
        });
      } catch {
        // ignore transient offer error if viewer disconnected
      }
    },
    [sendWs]
  );

  // Initial REST snapshot for active live rooms
  useEffect(() => {
    let cancelled = false;
    fetch('/api/live-streams')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { streams?: LiveRoomSummary[] } | null) => {
        if (!cancelled && data && Array.isArray(data.streams)) {
          setLiveRooms(data.streams);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Persistent /ws/live signaling connection
  useEffect(() => {
    unmountedRef.current = false;

    const connectWs = () => {
      if (unmountedRef.current) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws/live?peerId=${encodeURIComponent(peerIdRef.current)}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmountedRef.current) {
          ws.close();
          return;
        }
        setWsConnected(true);
        if (heartbeatTimerRef.current) window.clearInterval(heartbeatTimerRef.current);
        heartbeatTimerRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'heartbeat' }));
          }
        }, 20000);
      };

      ws.onmessage = async (event) => {
        try {
          const msg = JSON.parse(String(event.data || '{}')) as {
            event?: string;
            peerId?: string;
            rooms?: LiveRoomSummary[];
            room?: LiveRoomSummary;
            roomId?: string;
            viewerPeerId?: string;
            viewerCount?: number;
            fromPeerId?: string;
            sdp?: RTCSessionDescriptionInit;
            candidate?: RTCIceCandidateInit;
            playlistTitle?: string;
            queue?: LivePlaylistTrack[];
            currentTrackId?: string | null;
            isPlaying?: boolean;
            reaction?: {
              id: string;
              emoji: LiveReactionEmoji;
              senderPeerId: string;
              senderName: string;
              xPercent?: number;
              createdAtMs?: number;
            };
          };

          if (msg.event === 'init') {
            if (msg.peerId) peerIdRef.current = msg.peerId;
            if (Array.isArray(msg.rooms)) setLiveRooms(msg.rooms);
            return;
          }

          if (msg.event === 'rooms-updated' && Array.isArray(msg.rooms)) {
            setLiveRooms(msg.rooms);
            const activeWatch = watchingRoomRef.current;
            if (activeWatch) {
              const updated = msg.rooms.find((r) => r.roomId === activeWatch.roomId);
              if (updated) {
                setWatchingRoom(updated);
              }
            }
            const activeHost = hostedRoomRef.current;
            if (activeHost) {
              const updatedHost = msg.rooms.find((r) => r.roomId === activeHost.roomId);
              if (updatedHost) {
                setHostedRoom(updatedHost);
              }
            }
            return;
          }

          if (msg.event === 'host-started' && msg.room) {
            setHostedRoom(msg.room);
            setGoingLive(false);
            return;
          }

          if (msg.event === 'viewer-count' && msg.roomId && typeof msg.viewerCount === 'number') {
            const nextCount = msg.viewerCount;
            setHostedRoom((prev) =>
              prev && prev.roomId === msg.roomId ? { ...prev, viewerCount: nextCount } : prev
            );
            setWatchingRoom((prev) =>
              prev && prev.roomId === msg.roomId ? { ...prev, viewerCount: nextCount } : prev
            );
            return;
          }

          if (msg.event === 'viewer-joined' && msg.roomId && msg.viewerPeerId) {
            const activeHost = hostedRoomRef.current;
            if (activeHost && activeHost.roomId === msg.roomId) {
              if (typeof msg.viewerCount === 'number') {
                setHostedRoom((prev) => (prev ? { ...prev, viewerCount: msg.viewerCount! } : prev));
              }
              await createOfferForViewer(msg.roomId, msg.viewerPeerId);
            }
            return;
          }

          if (msg.event === 'viewer-left' && msg.viewerPeerId) {
            const pc = hostViewerPcsRef.current.get(msg.viewerPeerId);
            if (pc) {
              try {
                pc.close();
              } catch {
                // ignore
              }
              hostViewerPcsRef.current.delete(msg.viewerPeerId);
              hostPendingIceRef.current.delete(msg.viewerPeerId);
            }
            if (typeof msg.viewerCount === 'number') {
              setHostedRoom((prev) => (prev ? { ...prev, viewerCount: msg.viewerCount! } : prev));
            }
            return;
          }

          if (msg.event === 'room-joined' && msg.room) {
            setWatchingRoom(msg.room);
            setViewerState('connecting');
            return;
          }

          if (msg.event === 'stream-ended' && msg.roomId) {
            if (watchingRoomRef.current?.roomId === msg.roomId) {
              closeViewerPc();
              setViewerState('ended');
            }
            return;
          }

          if (msg.event === 'webrtc-offer' && msg.roomId && msg.sdp) {
            const activeWatch = watchingRoomRef.current;
            if (!activeWatch || activeWatch.roomId !== msg.roomId) return;

            closeViewerPc();
            const pc = new RTCPeerConnection(RTC_CONFIG);
            viewerPcRef.current = pc;
            viewerPendingIceRef.current = [];
            const incomingStream = new MediaStream();
            setRemoteStream(incomingStream);

            pc.ontrack = (trackEvent) => {
              if (trackEvent.streams && trackEvent.streams[0]) {
                setRemoteStream(trackEvent.streams[0]);
              } else {
                incomingStream.addTrack(trackEvent.track);
                setRemoteStream(new MediaStream(incomingStream.getTracks()));
              }
              setViewerState('live');
            };

            pc.onicecandidate = (iceEvent) => {
              if (iceEvent.candidate) {
                sendWs({
                  type: 'webrtc-ice',
                  roomId: msg.roomId,
                  toPeerId: msg.fromPeerId,
                  candidate: iceEvent.candidate.toJSON(),
                });
              }
            };

            pc.onconnectionstatechange = () => {
              if (pc.connectionState === 'connected') {
                setViewerState('live');
              } else if (pc.connectionState === 'disconnected') {
                setViewerState('reconnecting');
              } else if (pc.connectionState === 'failed') {
                setViewerState('ended');
              }
            };

            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            for (const queuedIce of viewerPendingIceRef.current) {
              try {
                await pc.addIceCandidate(new RTCIceCandidate(queuedIce));
              } catch {
                // ignore
              }
            }
            viewerPendingIceRef.current = [];

            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendWs({
              type: 'webrtc-answer',
              roomId: msg.roomId,
              sdp: { type: answer.type, sdp: answer.sdp || '' },
            });
            return;
          }

          if (msg.event === 'webrtc-answer' && msg.fromPeerId && msg.sdp) {
            const pc = hostViewerPcsRef.current.get(msg.fromPeerId);
            if (!pc) return;
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            const queued = hostPendingIceRef.current.get(msg.fromPeerId) || [];
            for (const ice of queued) {
              try {
                await pc.addIceCandidate(new RTCIceCandidate(ice));
              } catch {
                // ignore
              }
            }
            hostPendingIceRef.current.set(msg.fromPeerId, []);
            return;
          }

          if (msg.event === 'webrtc-ice' && msg.candidate) {
            // Either host receiving viewer ICE or viewer receiving host ICE
            if (msg.fromPeerId && hostViewerPcsRef.current.has(msg.fromPeerId)) {
              const pc = hostViewerPcsRef.current.get(msg.fromPeerId)!;
              if (pc.remoteDescription) {
                await pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
              } else {
                const list = hostPendingIceRef.current.get(msg.fromPeerId) || [];
                list.push(msg.candidate);
                hostPendingIceRef.current.set(msg.fromPeerId, list);
              }
            } else if (viewerPcRef.current && watchingRoomRef.current?.roomId === msg.roomId) {
              const pc = viewerPcRef.current;
              if (pc.remoteDescription) {
                await pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
              } else {
                viewerPendingIceRef.current.push(msg.candidate);
              }
            }
            return;
          }

          if (msg.event === 'live-reaction' && msg.roomId && msg.reaction) {
            const activeRoomId = hostedRoomRef.current?.roomId || watchingRoomRef.current?.roomId;
            if (activeRoomId && msg.roomId === activeRoomId) {
              spawnFloatingReaction(msg.reaction);
            }
            return;
          }

          if (msg.event === 'playlist-updated' && msg.roomId && Array.isArray(msg.queue)) {
            const applyRoomPlaylist = (prev: LiveRoomSummary | null) =>
              prev && prev.roomId === msg.roomId
                ? {
                    ...prev,
                    playlistTitle: msg.playlistTitle ?? prev.playlistTitle,
                    playlistQueue: msg.queue,
                    currentTrackId: msg.currentTrackId ?? null,
                    isPlayingPlaylist: Boolean(msg.isPlaying),
                  }
                : prev;
            setHostedRoom(applyRoomPlaylist);
            setWatchingRoom(applyRoomPlaylist);
            setLiveRooms((prev) =>
              prev.map((r) =>
                r.roomId === msg.roomId
                  ? {
                      ...r,
                      playlistTitle: msg.playlistTitle ?? r.playlistTitle,
                      playlistQueue: msg.queue,
                      currentTrackId: msg.currentTrackId ?? null,
                      isPlayingPlaylist: Boolean(msg.isPlaying),
                    }
                  : r
              )
            );
          }
        } catch {
          // ignore malformed signaling frames
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (heartbeatTimerRef.current) {
          window.clearInterval(heartbeatTimerRef.current);
          heartbeatTimerRef.current = null;
        }
        if (!unmountedRef.current) {
          reconnectTimerRef.current = window.setTimeout(connectWs, 2500);
        }
      };
    };

    connectWs();

    return () => {
      unmountedRef.current = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (heartbeatTimerRef.current) window.clearInterval(heartbeatTimerRef.current);
      if (hostedRoomRef.current) {
        sendWs({ type: 'host-stop', roomId: hostedRoomRef.current.roomId });
      }
      if (watchingRoomRef.current) {
        sendWs({ type: 'viewer-leave', roomId: watchingRoomRef.current.roomId });
      }
      closeAllHostViewerPcs();
      closeViewerPc();
      clearFloatingReactions();
      stopLocalMediaTracks();
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
    };
  }, [clearFloatingReactions, closeAllHostViewerPcs, closeViewerPc, createOfferForViewer, sendWs, spawnFloatingReaction, stopLocalMediaTracks]);

  const startCameraPreview = useCallback(
    async (requestedFacing: CameraFacingMode = facingMode): Promise<MediaStream | null> => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setMediaError('Camera and microphone capture is not supported in this browser.');
        return null;
      }
      setStartingPreview(true);
      setMediaError(null);
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: requestedFacing },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
        } catch {
          // Fallback to audio-only if camera hardware is missing/busy
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
            },
            video: false,
          });
        }

        const oldStream = localStreamRef.current;
        localStreamRef.current = stream;
        setLocalStream(stream);
        setFacingMode(requestedFacing);
        setIsScreenSharing(false);
        setMicEnabled(stream.getAudioTracks().some((t) => t.enabled));
        setCameraEnabled(stream.getVideoTracks().some((t) => t.enabled));

        if (hostedRoomRef.current) {
          replaceTracksOnActiveViewerPcs(stream);
          sendWs({
            type: 'host-update',
            roomId: hostedRoomRef.current.roomId,
            hasAudio: stream.getAudioTracks().some((t) => t.enabled),
            hasVideo: stream.getVideoTracks().some((t) => t.enabled),
          });
        }

        if (oldStream && oldStream !== stream) {
          oldStream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {
              // ignore
            }
          });
        }
        return stream;
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Camera or microphone permission was denied. Check browser permissions.';
        setMediaError(message);
        return null;
      } finally {
        setStartingPreview(false);
      }
    },
    [facingMode, replaceTracksOnActiveViewerPcs, sendWs]
  );

  const switchCameraFacing = useCallback(async () => {
    const nextFacing: CameraFacingMode = facingMode === 'user' ? 'environment' : 'user';
    await startCameraPreview(nextFacing);
  }, [facingMode, startCameraPreview]);

  const startScreenShare = useCallback(async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      setMediaError('Screen sharing is not supported on this device/browser.');
      return null;
    }
    setMediaError(null);
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
      });

      // Keep mic audio track if display share has no audio track
      if (displayStream.getAudioTracks().length === 0 && localStreamRef.current) {
        const existingAudio = localStreamRef.current.getAudioTracks()[0];
        if (existingAudio) {
          displayStream.addTrack(existingAudio.clone());
        }
      }

      const videoTrack = displayStream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          void startCameraPreview(facingMode);
        };
      }

      const oldStream = localStreamRef.current;
      localStreamRef.current = displayStream;
      setLocalStream(displayStream);
      setIsScreenSharing(true);
      setCameraEnabled(true);

      if (hostedRoomRef.current) {
        replaceTracksOnActiveViewerPcs(displayStream);
        sendWs({
          type: 'host-update',
          roomId: hostedRoomRef.current.roomId,
          hasAudio: displayStream.getAudioTracks().some((t) => t.enabled),
          hasVideo: true,
        });
      }

      if (oldStream && oldStream !== displayStream) {
        oldStream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // ignore
          }
        });
      }
      return displayStream;
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError' && err.name !== 'NotAllowedError') {
        setMediaError(err.message);
      }
      return null;
    }
  }, [facingMode, replaceTracksOnActiveViewerPcs, sendWs, startCameraPreview]);

  const toggleMic = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !micEnabled;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    setMicEnabled(next);
    if (hostedRoomRef.current) {
      sendWs({
        type: 'host-update',
        roomId: hostedRoomRef.current.roomId,
        hasAudio: next,
      });
    }
  }, [micEnabled, sendWs]);

  const toggleCamera = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !cameraEnabled;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    setCameraEnabled(next);
    if (hostedRoomRef.current) {
      sendWs({
        type: 'host-update',
        roomId: hostedRoomRef.current.roomId,
        hasVideo: next,
      });
    }
  }, [cameraEnabled, sendWs]);

  const goLive = useCallback(
    async (params: { title: string; category: string }): Promise<string | null> => {
      setMediaError(null);
      let activeStream = localStreamRef.current;
      if (!activeStream) {
        activeStream = await startCameraPreview(facingMode);
      }
      if (!activeStream) {
        return null;
      }

      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        setMediaError('Live signaling server is connecting. Please try again in a second.');
        return null;
      }

      setGoingLive(true);
      const roomId = `live_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const sent = sendWs({
        type: 'host-start',
        roomId,
        title: params.title.trim() || `${displayName}'s Live Stream`,
        category: params.category.trim() || 'General',
        hostUid: userId || peerIdRef.current,
        hostName: displayName,
        hostHandle: handle,
        hostAvatar: avatarUrl,
        hasAudio: activeStream.getAudioTracks().some((t) => t.enabled),
        hasVideo: activeStream.getVideoTracks().some((t) => t.enabled),
      });

      if (!sent) {
        setGoingLive(false);
        setMediaError('Could not connect to WebRTC live signaling server.');
        return null;
      }
      return roomId;
    },
    [avatarUrl, displayName, facingMode, handle, sendWs, startCameraPreview, userId]
  );

  const stopBroadcast = useCallback(
    (keepPreview = false) => {
      if (hostedRoomRef.current) {
        sendWs({
          type: 'host-stop',
          roomId: hostedRoomRef.current.roomId,
        });
      }
      setHostedRoom(null);
      setGoingLive(false);
      closeAllHostViewerPcs();
      clearFloatingReactions();
      if (!keepPreview) {
        stopLocalMediaTracks();
      }
    },
    [clearFloatingReactions, closeAllHostViewerPcs, sendWs, stopLocalMediaTracks]
  );

  const joinStream = useCallback(
    (room: LiveRoomSummary) => {
      if (watchingRoomRef.current && watchingRoomRef.current.roomId !== room.roomId) {
        sendWs({ type: 'viewer-leave', roomId: watchingRoomRef.current.roomId });
      }
      closeViewerPc();
      clearFloatingReactions();
      setWatchingRoom(room);
      setViewerState('connecting');
      sendWs({
        type: 'viewer-join',
        roomId: room.roomId,
        viewerName: displayName,
      });
    },
    [clearFloatingReactions, closeViewerPc, displayName, sendWs]
  );

  const leaveStream = useCallback(() => {
    if (watchingRoomRef.current) {
      sendWs({
        type: 'viewer-leave',
        roomId: watchingRoomRef.current.roomId,
      });
    }
    setWatchingRoom(null);
    setViewerState('idle');
    closeViewerPc();
    clearFloatingReactions();
  }, [clearFloatingReactions, closeViewerPc, sendWs]);

  const sendLiveReaction = useCallback(
    (emoji: LiveReactionEmoji) => {
      const activeRoomId = hostedRoomRef.current?.roomId || watchingRoomRef.current?.roomId;
      if (!activeRoomId) return;
      const reactionId = `rx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const xPercent = 6 + Math.floor(Math.random() * 22);
      spawnFloatingReaction({
        id: reactionId,
        emoji,
        senderPeerId: peerIdRef.current,
        senderName: displayName,
        xPercent,
        createdAtMs: Date.now(),
      });
      sendWs({
        type: 'live-reaction',
        roomId: activeRoomId,
        emoji,
        reactionId,
      });
    },
    [displayName, sendWs, spawnFloatingReaction]
  );

  const addLivePlaylistTrack = useCallback(
    (payload: {
      title: string;
      artistName: string;
      genre: string;
      style: string;
      bpm: number;
    }) => {
      const activeRoomId = hostedRoomRef.current?.roomId || watchingRoomRef.current?.roomId;
      if (!activeRoomId) return false;
      return sendWs({
        type: 'playlist-add',
        roomId: activeRoomId,
        title: payload.title,
        artistName: payload.artistName,
        genre: payload.genre,
        style: payload.style,
        bpm: payload.bpm,
        voterId: userId || peerIdRef.current,
        voterName: displayName,
      });
    },
    [displayName, sendWs, userId]
  );

  const toggleLivePlaylistUpvote = useCallback(
    (trackId: string) => {
      const activeRoomId = hostedRoomRef.current?.roomId || watchingRoomRef.current?.roomId;
      if (!activeRoomId) return false;
      return sendWs({
        type: 'playlist-upvote',
        roomId: activeRoomId,
        trackId,
        voterId: userId || peerIdRef.current,
        voterName: displayName,
      });
    },
    [displayName, sendWs, userId]
  );

  const controlLivePlaylist = useCallback(
    (
      action: 'play' | 'pause' | 'next' | 'select' | 'remove' | 'rename',
      opts?: { trackId?: string; playlistTitle?: string }
    ) => {
      const hostRoomId = hostedRoomRef.current?.roomId;
      if (!hostRoomId) return false;
      return sendWs({
        type: 'playlist-control',
        roomId: hostRoomId,
        action,
        trackId: opts?.trackId,
        playlistTitle: opts?.playlistTitle,
      });
    },
    [sendWs]
  );

  return {
    peerId: peerIdRef.current,
    wsConnected,
    liveRooms,
    localStream,
    hostedRoom,
    facingMode,
    micEnabled,
    cameraEnabled,
    isScreenSharing,
    mediaError,
    startingPreview,
    goingLive,
    watchingRoom,
    remoteStream,
    viewerState,
    floatingReactions,
    totalReactionsCount,
    startCameraPreview,
    stopLocalMediaTracks,
    switchCameraFacing,
    startScreenShare,
    toggleMic,
    toggleCamera,
    goLive,
    stopBroadcast,
    joinStream,
    leaveStream,
    sendLiveReaction,
    addLivePlaylistTrack,
    toggleLivePlaylistUpvote,
    controlLivePlaylist,
    clearMediaError: () => setMediaError(null),
  };
}
