import { useCallback, useEffect, useRef, useState } from 'react';
import { resolveApiUrl, safeApiFetch } from '../services/apiClient';

export const DEFAULT_STUDIO_LINK_IP = '192.168.1.100';
const STUDIO_LINK_STORAGE_KEY = 'sounddeck_studio_link_v1';

export type StudioLinkRole = 'idle' | 'broadcaster' | 'scanner';

export type StudioLinkConnectionState =
  | 'disconnected'
  | 'discovering'
  | 'broadcasting'
  | 'handshaking'
  | 'connected'
  | 'reconnecting'
  | 'error';

export type StudioLinkHandshakeStage =
  | 'idle'
  | 'signaling_ready'
  | 'gathering_ice'
  | 'sdp_offer_sent'
  | 'sdp_answer_applied'
  | 'datachannel_open';

export interface StudioLinkDiscoveredPeer {
  peerId: string;
  targetIp: string;
  role: 'broadcaster' | 'scanner';
  deviceLabel: string;
  discoveredLocalIps: string[];
  connected: boolean;
  connectedPeerId?: string | null;
  lastSeenAt: number;
  createdAt: number;
}

export interface PersistentStudioLinkRecord {
  active: boolean;
  targetIp: string;
  role: 'broadcaster' | 'scanner';
  peerLabel: string;
  connectedAt: number;
  connectionMode: 'peer' | 'loopback';
}

export interface StudioLinkIceSummary {
  localIps: string[];
  srflxIps: string[];
  mdnsCount: number;
  candidateCount: number;
}

export interface StudioLinkDirectProbeResult {
  status: 'idle' | 'probing' | 'reachable' | 'mixed_content_blocked' | 'unreachable';
  detail?: string;
}

export interface UseStudioLinkOptions {
  deviceLabel: string;
  studioBpm: number;
  activeTrackTitle: string;
  activeTab: string;
  onRemoteStudioSync?: (payload: {
    bpm?: number;
    activeTrackTitle?: string;
    activeTab?: string;
  }) => void;
}

interface SignalEnvelope {
  id: string;
  fromPeerId: string;
  fromLabel: string;
  toPeerId: string;
  targetIp: string;
  signalType: 'offer' | 'answer' | 'ice' | 'bye';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  createdAt: number;
}

export function isValidIpv4(raw: string): boolean {
  const trimmed = (raw || '').trim();
  const parts = trimmed.split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    const num = Number(part);
    return Number.isInteger(num) && num >= 0 && num <= 255;
  });
}

function generatePeerId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint8Array(8);
    crypto.getRandomValues(buf);
    return `sl_${Array.from(buf)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')}`;
  }
  return `sl_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function readPersistedStudioLink(): PersistentStudioLinkRecord | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(STUDIO_LINK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistentStudioLinkRecord>;
    if (
      parsed &&
      parsed.active &&
      typeof parsed.targetIp === 'string' &&
      isValidIpv4(parsed.targetIp)
    ) {
      return {
        active: true,
        targetIp: parsed.targetIp.trim(),
        role: parsed.role === 'broadcaster' ? 'broadcaster' : 'scanner',
        peerLabel:
          typeof parsed.peerLabel === 'string' && parsed.peerLabel.trim()
            ? parsed.peerLabel.trim()
            : parsed.targetIp.trim(),
        connectedAt: typeof parsed.connectedAt === 'number' ? parsed.connectedAt : Date.now(),
        connectionMode: parsed.connectionMode === 'loopback' ? 'loopback' : 'peer',
      };
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function writePersistedStudioLink(record: PersistentStudioLinkRecord | null): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (!record) {
      window.localStorage.removeItem(STUDIO_LINK_STORAGE_KEY);
    } else {
      window.localStorage.setItem(STUDIO_LINK_STORAGE_KEY, JSON.stringify(record));
    }
  } catch {
    // Ignore storage errors
  }
}

function parseCandidateMetadata(candidateStr: string): {
  ip?: string;
  typ?: string;
  isMdns: boolean;
} {
  const isMdns = /\.local\b/i.test(candidateStr);
  const ipMatch = candidateStr.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/);
  const typMatch = candidateStr.match(/\btyp\s+(host|srflx|prflx|relay)\b/i);
  const ip = ipMatch && isValidIpv4(ipMatch[1]) ? ipMatch[1] : undefined;
  return {
    ip,
    typ: typMatch ? typMatch[1].toLowerCase() : undefined,
    isMdns,
  };
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export function useStudioLink(options: UseStudioLinkOptions) {
  const [persistedLink, setPersistedLink] = useState<PersistentStudioLinkRecord | null>(() =>
    readPersistedStudioLink()
  );
  const [targetIp, setTargetIp] = useState<string>(
    () => readPersistedStudioLink()?.targetIp || DEFAULT_STUDIO_LINK_IP
  );
  const [role, setRole] = useState<StudioLinkRole>('idle');
  const [connectionState, setConnectionState] = useState<StudioLinkConnectionState>(() =>
    readPersistedStudioLink() ? 'reconnecting' : 'disconnected'
  );
  const [handshakeStage, setHandshakeStage] = useState<StudioLinkHandshakeStage>('idle');
  const [signalingTransport, setSignalingTransport] = useState<'none' | 'websocket' | 'sse'>('none');
  const [discoveredPeers, setDiscoveredPeers] = useState<StudioLinkDiscoveredPeer[]>([]);
  const [iceSummary, setIceSummary] = useState<StudioLinkIceSummary>({
    localIps: [],
    srflxIps: [],
    mdnsCount: 0,
    candidateCount: 0,
  });
  const [directProbe, setDirectProbe] = useState<StudioLinkDirectProbeResult>({ status: 'idle' });
  const [connectedPeerLabel, setConnectedPeerLabel] = useState<string | null>(
    () => readPersistedStudioLink()?.peerLabel || null
  );
  const [connectionMode, setConnectionMode] = useState<'peer' | 'loopback' | null>(
    () => readPersistedStudioLink()?.connectionMode || null
  );
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [lastSyncMessage, setLastSyncMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const peerIdRef = useRef<string>(generatePeerId());
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const loopbackRemotePcRef = useRef<RTCPeerConnection | null>(null);
  const dataChannelRef = useRef<RTCDataChannel | null>(null);
  const loopbackDataChannelRef = useRef<RTCDataChannel | null>(null);
  const remotePeerIdRef = useRef<string | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const sseRef = useRef<EventSource | null>(null);
  const heartbeatTimerRef = useRef<number | null>(null);
  const autoConnectAttemptedRef = useRef<Set<string>>(new Set());

  const targetIpRef = useRef(targetIp);
  targetIpRef.current = targetIp;
  const roleRef = useRef(role);
  roleRef.current = role;
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const isWebRtcSupported =
    typeof window !== 'undefined' && typeof window.RTCPeerConnection !== 'undefined';

  const cleanupPeerConnections = useCallback(() => {
    pendingIceRef.current = [];
    remotePeerIdRef.current = null;
    if (dataChannelRef.current) {
      try {
        dataChannelRef.current.close();
      } catch {
        // ignore close error
      }
      dataChannelRef.current = null;
    }
    if (loopbackDataChannelRef.current) {
      try {
        loopbackDataChannelRef.current.close();
      } catch {
        // ignore close error
      }
      loopbackDataChannelRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {
        // ignore close error
      }
      pcRef.current = null;
    }
    if (loopbackRemotePcRef.current) {
      try {
        loopbackRemotePcRef.current.close();
      } catch {
        // ignore close error
      }
      loopbackRemotePcRef.current = null;
    }
  }, []);

  const cleanupSignalingChannels = useCallback(() => {
    if (heartbeatTimerRef.current !== null) {
      window.clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore close error
      }
      wsRef.current = null;
    }
    if (sseRef.current) {
      try {
        sseRef.current.close();
      } catch {
        // ignore close error
      }
      sseRef.current = null;
    }
    setSignalingTransport('none');
  }, []);

  const recordIceCandidate = useCallback((candidateStr: string) => {
    const parsed = parseCandidateMetadata(candidateStr);
    setIceSummary((prev) => {
      const nextLocal =
        parsed.ip && parsed.typ === 'host' && !prev.localIps.includes(parsed.ip)
          ? [...prev.localIps, parsed.ip]
          : prev.localIps;
      const nextSrflx =
        parsed.ip && parsed.typ === 'srflx' && !prev.srflxIps.includes(parsed.ip)
          ? [...prev.srflxIps, parsed.ip]
          : prev.srflxIps;
      return {
        localIps: nextLocal,
        srflxIps: nextSrflx,
        mdnsCount: parsed.isMdns ? prev.mdnsCount + 1 : prev.mdnsCount,
        candidateCount: prev.candidateCount + 1,
      };
    });
  }, []);

  const gatherLocalIceProfile = useCallback(async (): Promise<string[]> => {
    if (!isWebRtcSupported) return [];
    return new Promise<string[]>((resolve) => {
      const found = new Set<string>();
      let settled = false;
      let probePc: RTCPeerConnection | null = null;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (probePc) {
          try {
            probePc.close();
          } catch {
            // ignore close error
          }
        }
        resolve(Array.from(found));
      };

      const timer = window.setTimeout(finish, 1400);
      try {
        probePc = new RTCPeerConnection(RTC_CONFIG);
        probePc.createDataChannel('ice-probe');
        probePc.onicecandidate = (event) => {
          if (!event.candidate) {
            window.clearTimeout(timer);
            finish();
            return;
          }
          const candStr = event.candidate.candidate || '';
          recordIceCandidate(candStr);
          const parsed = parseCandidateMetadata(candStr);
          if (parsed.ip && parsed.typ === 'host') {
            found.add(parsed.ip);
          }
        };
        void probePc
          .createOffer()
          .then((offer) => probePc?.setLocalDescription(offer))
          .catch(() => {
            window.clearTimeout(timer);
            finish();
          });
      } catch {
        window.clearTimeout(timer);
        finish();
      }
    });
  }, [isWebRtcSupported, recordIceCandidate]);

  const sendSignal = useCallback(
    async (
      toPeerId: string,
      signalType: 'offer' | 'answer' | 'ice' | 'bye',
      payload: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }
    ) => {
      const ip = targetIpRef.current.trim();
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(
            JSON.stringify({
              type: 'signal',
              peerId: peerIdRef.current,
              toPeerId,
              targetIp: ip,
              signalType,
              ...payload,
            })
          );
          return;
        } catch {
          // Fall back to HTTP POST signal
        }
      }
      await safeApiFetch('/api/studio-link/signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fromPeerId: peerIdRef.current,
          toPeerId,
          targetIp: ip,
          signalType,
          ...payload,
        }),
      });
    },
    []
  );

  const wireDataChannel = useCallback(
    (
      channel: RTCDataChannel,
      remoteLabel: string,
      activeRole: 'broadcaster' | 'scanner',
      mode: 'peer' | 'loopback',
      remotePeerId?: string
    ) => {
      dataChannelRef.current = channel;
      channel.onopen = () => {
        setConnectionState('connected');
        setHandshakeStage('datachannel_open');
        setConnectedPeerLabel(remoteLabel);
        setConnectionMode(mode);
        setErrorMessage(null);

        const nextPersisted: PersistentStudioLinkRecord = {
          active: true,
          targetIp: targetIpRef.current.trim(),
          role: activeRole,
          peerLabel: remoteLabel,
          connectedAt: Date.now(),
          connectionMode: mode,
        };
        setPersistedLink(nextPersisted);
        writePersistedStudioLink(nextPersisted);

        if (mode === 'peer') {
          void safeApiFetch('/api/studio-link/connected', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              peerId: peerIdRef.current,
              remotePeerId: remotePeerId || null,
              targetIp: targetIpRef.current.trim(),
            }),
          });
        }

        try {
          channel.send(
            JSON.stringify({
              type: 'hello',
              peerLabel: optionsRef.current.deviceLabel,
              targetIp: targetIpRef.current.trim(),
            })
          );
          channel.send(
            JSON.stringify({
              type: 'ping',
              sentAt: performance.now(),
            })
          );
        } catch {
          // ignore initial frame error
        }
      };

      channel.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type?: string;
            sentAt?: number;
            peerLabel?: string;
            bpm?: number;
            activeTrackTitle?: string;
            activeTab?: string;
          };
          if (msg.type === 'ping' && typeof msg.sentAt === 'number') {
            channel.send(JSON.stringify({ type: 'pong', sentAt: msg.sentAt }));
          } else if (msg.type === 'pong' && typeof msg.sentAt === 'number') {
            const measured = Math.max(1, Math.round(performance.now() - msg.sentAt));
            setRttMs(measured);
          } else if (msg.type === 'hello' && msg.peerLabel) {
            setConnectedPeerLabel(msg.peerLabel);
          } else if (msg.type === 'studio_sync') {
            setLastSyncMessage(
              `Synced ${msg.bpm ? `${msg.bpm} BPM` : ''} ${msg.activeTrackTitle || ''}`.trim()
            );
            optionsRef.current.onRemoteStudioSync?.({
              bpm: msg.bpm,
              activeTrackTitle: msg.activeTrackTitle,
              activeTab: msg.activeTab,
            });
          }
        } catch {
          // Ignore invalid JSON frames
        }
      };

      channel.onclose = () => {
        setConnectionState((prev) =>
          prev === 'connected' ? (readPersistedStudioLink() ? 'reconnecting' : 'disconnected') : prev
        );
      };
    },
    []
  );

  const createConfiguredPeerConnection = useCallback(
    (
      remotePeerId: string,
      remoteLabel: string,
      activeRole: 'broadcaster' | 'scanner'
    ): RTCPeerConnection => {
      cleanupPeerConnections();
      remotePeerIdRef.current = remotePeerId;
      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        recordIceCandidate(event.candidate.candidate || '');
        void sendSignal(remotePeerId, 'ice', {
          candidate: event.candidate.toJSON(),
        });
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setConnectionState('connected');
          setHandshakeStage('datachannel_open');
        } else if (pc.connectionState === 'connecting') {
          setConnectionState('handshaking');
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          setConnectionState(readPersistedStudioLink() ? 'reconnecting' : 'disconnected');
        }
      };

      pc.ondatachannel = (event) => {
        wireDataChannel(event.channel, remoteLabel, activeRole, 'peer', remotePeerId);
      };

      return pc;
    },
    [cleanupPeerConnections, recordIceCandidate, sendSignal, wireDataChannel]
  );

  const connectToPeer = useCallback(
    async (peer: StudioLinkDiscoveredPeer) => {
      if (!isWebRtcSupported) {
        setErrorMessage('WebRTC RTCPeerConnection is not supported in this browser.');
        return;
      }
      try {
        setErrorMessage(null);
        setConnectionState('handshaking');
        setHandshakeStage('gathering_ice');
        const pc = createConfiguredPeerConnection(peer.peerId, peer.deviceLabel, 'scanner');
        const channel = pc.createDataChannel('sounddeck-studio-link', { ordered: true });
        wireDataChannel(channel, peer.deviceLabel, 'scanner', 'peer', peer.peerId);

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        setHandshakeStage('sdp_offer_sent');
        await sendSignal(peer.peerId, 'offer', {
          sdp: { type: offer.type, sdp: offer.sdp || '' },
        });
      } catch (err) {
        setConnectionState('error');
        setErrorMessage(err instanceof Error ? err.message : 'Failed to initiate WebRTC offer.');
      }
    },
    [createConfiguredPeerConnection, isWebRtcSupported, sendSignal, wireDataChannel]
  );

  const handleIncomingSignal = useCallback(
    async (signal: SignalEnvelope) => {
      if (!isWebRtcSupported) return;
      try {
        if (signal.signalType === 'offer' && signal.sdp) {
          setConnectionState('handshaking');
          setHandshakeStage('sdp_offer_sent');
          const pc = createConfiguredPeerConnection(
            signal.fromPeerId,
            signal.fromLabel || signal.targetIp,
            roleRef.current === 'broadcaster' ? 'broadcaster' : 'scanner'
          );
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));

          for (const queuedIce of pendingIceRef.current) {
            await pc.addIceCandidate(new RTCIceCandidate(queuedIce));
          }
          pendingIceRef.current = [];

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          setHandshakeStage('sdp_answer_applied');
          await sendSignal(signal.fromPeerId, 'answer', {
            sdp: { type: answer.type, sdp: answer.sdp || '' },
          });
          return;
        }

        if (signal.signalType === 'answer' && signal.sdp && pcRef.current) {
          if (pcRef.current.signalingState === 'have-local-offer') {
            await pcRef.current.setRemoteDescription(new RTCSessionDescription(signal.sdp));
            setHandshakeStage('sdp_answer_applied');
            for (const queuedIce of pendingIceRef.current) {
              await pcRef.current.addIceCandidate(new RTCIceCandidate(queuedIce));
            }
            pendingIceRef.current = [];
          }
          return;
        }

        if (signal.signalType === 'ice' && signal.candidate) {
          recordIceCandidate(signal.candidate.candidate || '');
          const pc = pcRef.current;
          if (pc && pc.remoteDescription && remotePeerIdRef.current === signal.fromPeerId) {
            await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
          } else {
            pendingIceRef.current.push(signal.candidate);
          }
          return;
        }

        if (signal.signalType === 'bye') {
          cleanupPeerConnections();
          setConnectionState(readPersistedStudioLink() ? 'reconnecting' : 'disconnected');
        }
      } catch (err) {
        setConnectionState('error');
        setErrorMessage(err instanceof Error ? err.message : 'WebRTC signaling handshake failed.');
      }
    },
    [cleanupPeerConnections, createConfiguredPeerConnection, isWebRtcSupported, recordIceCandidate, sendSignal]
  );

  const openSignalingSession = useCallback(
    async (nextRole: 'broadcaster' | 'scanner', ip: string, autoConnectToBroadcaster: boolean) => {
      cleanupSignalingChannels();
      setHandshakeStage('signaling_ready');
      const localIps = await gatherLocalIceProfile();

      const regRes = await safeApiFetch<{
        ok: boolean;
        peers?: StudioLinkDiscoveredPeer[];
      }>('/api/studio-link/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          peerId: peerIdRef.current,
          targetIp: ip,
          role: nextRole,
          deviceLabel: optionsRef.current.deviceLabel,
          discoveredLocalIps: localIps,
        }),
      });

      if (!regRes.ok) {
        setErrorMessage(regRes.error || 'Unable to register with Studio Link signaling server.');
        setConnectionState('error');
        return;
      }

      const initialPeers = regRes.data?.peers || [];
      setDiscoveredPeers(initialPeers);

      const handleRoomEventPayload = (payload: {
        event?: string;
        peer?: StudioLinkDiscoveredPeer;
        peers?: StudioLinkDiscoveredPeer[];
        peerId?: string;
        signal?: SignalEnvelope;
      }) => {
        if (payload.event === 'init' && Array.isArray(payload.peers)) {
          setDiscoveredPeers(payload.peers);
          if (autoConnectToBroadcaster && nextRole === 'scanner') {
            const firstBroadcaster = payload.peers.find((p) => p.role === 'broadcaster');
            if (firstBroadcaster && !autoConnectAttemptedRef.current.has(firstBroadcaster.peerId)) {
              autoConnectAttemptedRef.current.add(firstBroadcaster.peerId);
              void connectToPeer(firstBroadcaster);
            }
          }
        } else if (payload.event === 'peer-discovered' && payload.peer) {
          const discovered = payload.peer;
          setDiscoveredPeers((prev) => {
            const filtered = prev.filter((p) => p.peerId !== discovered.peerId);
            return [discovered, ...filtered];
          });
          if (
            autoConnectToBroadcaster &&
            nextRole === 'scanner' &&
            discovered.role === 'broadcaster' &&
            !autoConnectAttemptedRef.current.has(discovered.peerId)
          ) {
            autoConnectAttemptedRef.current.add(discovered.peerId);
            void connectToPeer(discovered);
          }
        } else if (payload.event === 'peer-left' && payload.peerId) {
          setDiscoveredPeers((prev) => prev.filter((p) => p.peerId !== payload.peerId));
        } else if (payload.event === 'signal' && payload.signal) {
          void handleIncomingSignal(payload.signal);
        }
      };

      const startSseFallback = () => {
        if (typeof EventSource === 'undefined' || sseRef.current) return;
        const sseUrl = resolveApiUrl(
          `/api/studio-link/events?peerId=${encodeURIComponent(peerIdRef.current)}&targetIp=${encodeURIComponent(ip)}`
        );
        const es = new EventSource(sseUrl);
        sseRef.current = es;
        es.onopen = () => {
          setSignalingTransport((prev) => (prev === 'websocket' ? prev : 'sse'));
        };
        es.addEventListener('studio-link', (evt) => {
          try {
            const parsed = JSON.parse((evt as MessageEvent).data);
            handleRoomEventPayload(parsed);
          } catch {
            // ignore parse error
          }
        });
      };

      if (typeof window !== 'undefined' && typeof WebSocket !== 'undefined') {
        try {
          const customOrigin = (import.meta.env.VITE_API_ORIGIN || '').trim();
          const baseHttp = customOrigin || window.location.origin;
          const wsUrl = new URL(
            `/ws/studio-link?peerId=${encodeURIComponent(peerIdRef.current)}`,
            baseHttp
          );
          wsUrl.protocol = wsUrl.protocol === 'https:' ? 'wss:' : 'ws:';
          const ws = new WebSocket(wsUrl.toString());
          wsRef.current = ws;

          const fallbackTimer = window.setTimeout(() => {
            if (ws.readyState !== WebSocket.OPEN) {
              startSseFallback();
            }
          }, 1800);

          ws.onopen = () => {
            window.clearTimeout(fallbackTimer);
            setSignalingTransport('websocket');
            ws.send(
              JSON.stringify({
                type: 'register',
                peerId: peerIdRef.current,
                targetIp: ip,
                role: nextRole,
                deviceLabel: optionsRef.current.deviceLabel,
                discoveredLocalIps: localIps,
              })
            );
          };
          ws.onmessage = (event) => {
            try {
              const parsed = JSON.parse(String(event.data));
              handleRoomEventPayload(parsed);
            } catch {
              // ignore malformed message
            }
          };
          ws.onerror = () => {
            window.clearTimeout(fallbackTimer);
            startSseFallback();
          };
          ws.onclose = () => {
            if (wsRef.current === ws) {
              wsRef.current = null;
              startSseFallback();
            }
          };
        } catch {
          startSseFallback();
        }
      } else {
        startSseFallback();
      }

      heartbeatTimerRef.current = window.setInterval(() => {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'heartbeat', peerId: peerIdRef.current }));
        }
      }, 25_000);

      if (autoConnectToBroadcaster && nextRole === 'scanner') {
        const firstBroadcaster = initialPeers.find((p) => p.role === 'broadcaster');
        if (firstBroadcaster && !autoConnectAttemptedRef.current.has(firstBroadcaster.peerId)) {
          autoConnectAttemptedRef.current.add(firstBroadcaster.peerId);
          void connectToPeer(firstBroadcaster);
        }
      }
    },
    [
      cleanupSignalingChannels,
      connectToPeer,
      gatherLocalIceProfile,
      handleIncomingSignal,
    ]
  );

  const startBroadcast = useCallback(
    async (ipOverride?: string) => {
      const ip = (ipOverride ?? targetIpRef.current).trim();
      if (!isValidIpv4(ip)) {
        setErrorMessage('Enter a valid IPv4 address such as 192.168.1.100.');
        return;
      }
      setTargetIp(ip);
      setErrorMessage(null);
      autoConnectAttemptedRef.current.clear();
      cleanupPeerConnections();
      setRole('broadcaster');
      setConnectionState('broadcasting');
      await openSignalingSession('broadcaster', ip, false);
    },
    [cleanupPeerConnections, openSignalingSession]
  );

  const probeLocalHttpBeacon = useCallback(async (ip: string) => {
    if (typeof window === 'undefined') return;
    if (window.location.protocol === 'https:') {
      setDirectProbe({
        status: 'mixed_content_blocked',
        detail: `HTTPS browsers block direct http://${ip}:3000 probes; WebRTC signaling bridge active.`,
      });
      return;
    }
    setDirectProbe({ status: 'probing', detail: `Probing http://${ip}:3000/api/studio-link/beacon` });
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 1600);
    try {
      const res = await fetch(`http://${ip}:3000/api/studio-link/beacon?ip=${encodeURIComponent(ip)}`, {
        method: 'GET',
        mode: 'cors',
        signal: controller.signal,
      });
      if (res.ok) {
        setDirectProbe({ status: 'reachable', detail: `Local SoundDeck node responded at ${ip}:3000.` });
      } else {
        setDirectProbe({ status: 'unreachable', detail: `No HTTP server at ${ip}:3000 (HTTP ${res.status}).` });
      }
    } catch {
      setDirectProbe({
        status: 'unreachable',
        detail: `No direct HTTP beacon at ${ip}:3000 — scanning WebRTC signaling peers.`,
      });
    } finally {
      window.clearTimeout(timer);
    }
  }, []);

  const scanForAddress = useCallback(
    async (ipOverride?: string, autoConnect = true) => {
      const ip = (ipOverride ?? targetIpRef.current).trim();
      if (!isValidIpv4(ip)) {
        setErrorMessage('Enter a valid IPv4 address such as 192.168.1.100.');
        return;
      }
      setTargetIp(ip);
      setErrorMessage(null);
      autoConnectAttemptedRef.current.clear();
      cleanupPeerConnections();
      setRole('scanner');
      setConnectionState('discovering');
      void probeLocalHttpBeacon(ip);
      await openSignalingSession('scanner', ip, autoConnect);
    },
    [cleanupPeerConnections, openSignalingSession, probeLocalHttpBeacon]
  );

  const connectLoopbackHandshake = useCallback(
    async (ipOverride?: string) => {
      if (!isWebRtcSupported) {
        setErrorMessage('WebRTC RTCPeerConnection is not available in this browser.');
        return;
      }
      const ip = (ipOverride ?? targetIpRef.current).trim();
      if (!isValidIpv4(ip)) {
        setErrorMessage('Enter a valid IPv4 address such as 192.168.1.100.');
        return;
      }

      setTargetIp(ip);
      setErrorMessage(null);
      cleanupPeerConnections();
      setRole('scanner');
      setConnectionState('handshaking');
      setHandshakeStage('gathering_ice');

      try {
        const localPc = new RTCPeerConnection(RTC_CONFIG);
        const remotePc = new RTCPeerConnection(RTC_CONFIG);
        pcRef.current = localPc;
        loopbackRemotePcRef.current = remotePc;

        localPc.onicecandidate = (e) => {
          if (!e.candidate) return;
          recordIceCandidate(e.candidate.candidate || '');
          void remotePc.addIceCandidate(e.candidate).catch(() => {});
        };
        remotePc.onicecandidate = (e) => {
          if (!e.candidate) return;
          void localPc.addIceCandidate(e.candidate).catch(() => {});
        };

        remotePc.ondatachannel = (event) => {
          const remoteCh = event.channel;
          loopbackDataChannelRef.current = remoteCh;
          remoteCh.onmessage = (msgEvt) => {
            try {
              const payload = JSON.parse(String(msgEvt.data)) as { type?: string; sentAt?: number };
              if (payload.type === 'ping' && typeof payload.sentAt === 'number') {
                remoteCh.send(JSON.stringify({ type: 'pong', sentAt: payload.sentAt }));
              }
            } catch {
              // ignore non-json
            }
          };
        };

        const ch = localPc.createDataChannel('sounddeck-studio-link', { ordered: true });
        wireDataChannel(ch, `Local Host (${ip})`, 'scanner', 'loopback');

        const offer = await localPc.createOffer();
        await localPc.setLocalDescription(offer);
        setHandshakeStage('sdp_offer_sent');

        await remotePc.setRemoteDescription(offer);
        const answer = await remotePc.createAnswer();
        await remotePc.setLocalDescription(answer);
        await localPc.setRemoteDescription(answer);
        setHandshakeStage('sdp_answer_applied');
      } catch (err) {
        setConnectionState('error');
        setErrorMessage(err instanceof Error ? err.message : 'WebRTC loopback handshake failed.');
      }
    },
    [cleanupPeerConnections, isWebRtcSupported, recordIceCandidate, wireDataChannel]
  );

  const sendPing = useCallback(() => {
    const ch = dataChannelRef.current;
    if (!ch || ch.readyState !== 'open') return false;
    try {
      ch.send(JSON.stringify({ type: 'ping', sentAt: performance.now() }));
      return true;
    } catch {
      return false;
    }
  }, []);

  const syncStudioStateOverLink = useCallback(() => {
    const ch = dataChannelRef.current;
    if (!ch || ch.readyState !== 'open') return false;
    try {
      ch.send(
        JSON.stringify({
          type: 'studio_sync',
          bpm: optionsRef.current.studioBpm,
          activeTrackTitle: optionsRef.current.activeTrackTitle,
          activeTab: optionsRef.current.activeTab,
        })
      );
      setLastSyncMessage(
        `Sent ${optionsRef.current.studioBpm} BPM · ${optionsRef.current.activeTrackTitle}`
      );
      return true;
    } catch {
      return false;
    }
  }, []);

  const disconnect = useCallback(
    async (forgetPersistentBadge = false) => {
      if (remotePeerIdRef.current) {
        await sendSignal(remotePeerIdRef.current, 'bye', {}).catch(() => {});
      }
      await safeApiFetch('/api/studio-link/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ peerId: peerIdRef.current }),
      }).catch(() => {});

      cleanupPeerConnections();
      cleanupSignalingChannels();
      setRole('idle');
      setHandshakeStage('idle');
      setRttMs(null);
      setErrorMessage(null);

      if (forgetPersistentBadge) {
        setPersistedLink(null);
        writePersistedStudioLink(null);
        setConnectedPeerLabel(null);
        setConnectionMode(null);
        setConnectionState('disconnected');
      } else if (readPersistedStudioLink()) {
        setConnectionState('reconnecting');
      } else {
        setConnectionState('disconnected');
      }
    },
    [cleanupPeerConnections, cleanupSignalingChannels, sendSignal]
  );

  // Restore persisted Studio Link on mount and attempt background signaling reconnect
  useEffect(() => {
    const saved = readPersistedStudioLink();
    if (!saved) return;
    if (saved.connectionMode === 'loopback') {
      void connectLoopbackHandshake(saved.targetIp);
    } else if (saved.role === 'broadcaster') {
      void startBroadcast(saved.targetIp);
    } else {
      void scanForAddress(saved.targetIp, true);
    }
    return () => {
      cleanupPeerConnections();
      cleanupSignalingChannels();
    };
    // Only run once on mount to restore persisted link
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasPersistentBadge = Boolean(persistedLink?.active || connectionState === 'connected');
  const isTargetIpValid = isValidIpv4(targetIp);

  return {
    peerId: peerIdRef.current,
    targetIp,
    setTargetIp,
    isTargetIpValid,
    isWebRtcSupported,
    role,
    connectionState,
    handshakeStage,
    signalingTransport,
    discoveredPeers,
    iceSummary,
    directProbe,
    connectedPeerLabel,
    connectionMode,
    persistedLink,
    hasPersistentBadge,
    rttMs,
    lastSyncMessage,
    errorMessage,
    startBroadcast,
    scanForAddress,
    connectToPeer,
    connectLoopbackHandshake,
    sendPing,
    syncStudioStateOverLink,
    disconnect,
  };
}
