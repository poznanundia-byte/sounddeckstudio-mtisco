import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Link2,
  Radio,
  RefreshCw,
  Search,
  Send,
  Smartphone,
  Unplug,
  Wifi,
  X,
} from 'lucide-react';
import {
  DEFAULT_STUDIO_LINK_IP,
  type StudioLinkConnectionState,
  type StudioLinkDirectProbeResult,
  type StudioLinkDiscoveredPeer,
  type StudioLinkHandshakeStage,
  type StudioLinkIceSummary,
  type StudioLinkRole,
  type PersistentStudioLinkRecord,
} from '../hooks/useStudioLink';
import {
  buildStudioActionUrl,
  copyTextSafely,
  getShareableAppUrl,
  getStudioAppBaseUrl,
} from '../assets/studioAssets';

interface StudioLinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetIp: string;
  onTargetIpChange: (ip: string) => void;
  isTargetIpValid: boolean;
  isWebRtcSupported: boolean;
  role: StudioLinkRole;
  connectionState: StudioLinkConnectionState;
  handshakeStage: StudioLinkHandshakeStage;
  signalingTransport: 'none' | 'websocket' | 'sse';
  discoveredPeers: StudioLinkDiscoveredPeer[];
  iceSummary: StudioLinkIceSummary;
  directProbe: StudioLinkDirectProbeResult;
  connectedPeerLabel: string | null;
  connectionMode: 'peer' | 'loopback' | null;
  persistedLink: PersistentStudioLinkRecord | null;
  rttMs: number | null;
  lastSyncMessage: string | null;
  errorMessage: string | null;
  studioBpm: number;
  activeTrackTitle: string;
  onStartBroadcast: (ip?: string) => Promise<void>;
  onScanForAddress: (ip?: string, autoConnect?: boolean) => Promise<void>;
  onConnectToPeer: (peer: StudioLinkDiscoveredPeer) => Promise<void>;
  onConnectLoopback: (ip?: string) => Promise<void>;
  onSendPing: () => boolean;
  onSyncStudioState: () => boolean;
  onDisconnect: (forgetPersistentBadge?: boolean) => Promise<void>;
}

const HANDSHAKE_STEPS: { id: StudioLinkHandshakeStage; label: string }[] = [
  { id: 'signaling_ready', label: 'Signaling Channel' },
  { id: 'gathering_ice', label: 'ICE Gathering' },
  { id: 'sdp_offer_sent', label: 'SDP Offer' },
  { id: 'sdp_answer_applied', label: 'SDP Answer' },
  { id: 'datachannel_open', label: 'DataChannel Open' },
];

function getStepRank(stage: StudioLinkHandshakeStage): number {
  const idx = HANDSHAKE_STEPS.findIndex((s) => s.id === stage);
  return idx;
}

export const StudioLinkModal: React.FC<StudioLinkModalProps> = ({
  isOpen,
  onClose,
  targetIp,
  onTargetIpChange,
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
  rttMs,
  lastSyncMessage,
  errorMessage,
  studioBpm,
  activeTrackTitle,
  onStartBroadcast,
  onScanForAddress,
  onConnectToPeer,
  onConnectLoopback,
  onSendPing,
  onSyncStudioState,
  onDisconnect,
}) => {
  const [qrMode, setQrMode] = useState<'broadcast' | 'scan'>('broadcast');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const shareBase = getShareableAppUrl() || getStudioAppBaseUrl() || '/';
  const cleanIp = isTargetIpValid ? targetIp.trim() : DEFAULT_STUDIO_LINK_IP;
  const inviteUrl = buildStudioActionUrl(shareBase, {
    studioLink: cleanIp,
    mode: qrMode,
  });

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    QRCode.toDataURL(inviteUrl, {
      width: 176,
      margin: 1,
      color: { dark: '#0B0D10', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [inviteUrl, isOpen]);

  if (!isOpen) return null;

  const currentRank = getStepRank(handshakeStage);
  const isConnected = connectionState === 'connected';
  const broadcasters = discoveredPeers.filter((p) => p.role === 'broadcaster');
  const otherPeers = discoveredPeers.filter((p) => p.role !== 'broadcaster');

  const statusText =
    connectionState === 'connected'
      ? `Connected · ${connectedPeerLabel || cleanIp}`
      : connectionState === 'broadcasting'
      ? `Broadcasting for ${cleanIp}`
      : connectionState === 'discovering'
      ? `Scanning for ${cleanIp}`
      : connectionState === 'handshaking'
      ? 'WebRTC Handshake in Progress'
      : connectionState === 'reconnecting'
      ? `Studio Link Saved · Waiting for ${cleanIp}`
      : connectionState === 'error'
      ? 'Connection Attention Needed'
      : 'Ready to Discover or Broadcast';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="studio-link-modal-title"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-[#13161B] border border-[#232833] shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#232833] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                isConnected
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                  : 'bg-amber-500/15 border-amber-500/40 text-amber-400'
              }`}
            >
              <Link2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="studio-link-modal-title"
                className="font-display text-base sm:text-lg font-bold text-slate-100 truncate"
              >
                Studio Link · WebRTC Network Discovery
              </h2>
              <p className="text-xs text-slate-400 truncate">
                {statusText}
                {signalingTransport !== 'none' ? ` · Signaling (${signalingTransport.toUpperCase()})` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Studio Link dialog"
            className="min-w-[44px] min-h-[44px] rounded-xl text-slate-400 hover:text-slate-100 hover:bg-[#1B2028] flex items-center justify-center transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
          {!isWebRtcSupported && (
            <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-700/60 text-xs text-rose-200">
              WebRTC <code className="font-mono">RTCPeerConnection</code> is disabled or unsupported in this browser.
            </div>
          )}

          {errorMessage && (
            <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-700/50 text-xs text-rose-200">
              {errorMessage}
            </div>
          )}

          {/* Persistent Studio Link Active Banner */}
          {(persistedLink || isConnected) && (
            <div className="p-4 rounded-xl bg-[#0B0D10] border border-emerald-500/40 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                      isConnected ? 'bg-emerald-400' : 'bg-amber-400'
                    }`}
                  />
                  <span>
                    {isConnected ? 'Studio Link Connected' : 'Studio Link Saved (Reconnecting)'}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-300">
                  <span>{cleanIp}</span>
                  {connectionMode && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{connectionMode === 'loopback' ? 'Local WebRTC' : 'Peer Link'}</span>
                    </>
                  )}
                  {rttMs !== null && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-emerald-300">{rttMs} ms RTT</span>
                    </>
                  )}
                </div>
              </div>

              <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2">
                <span>Peer: {connectedPeerLabel || persistedLink?.peerLabel || cleanIp}</span>
                {lastSyncMessage && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-300">{lastSyncMessage}</span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isConnected && (
                  <>
                    <button
                      type="button"
                      onClick={() => onSyncStudioState()}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Sync Studio State ({studioBpm} BPM)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSendPing()}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-slate-100 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
                      <span>Measure RTT</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void onDisconnect(true)}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#1B2028] hover:bg-rose-950/60 border border-[#2A313E] hover:border-rose-700/60 text-xs font-medium text-rose-300 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ml-auto"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  <span>Disconnect &amp; Remove Badge</span>
                </button>
              </div>
            </div>
          )}

          {/* Target Local IP & Primary Actions */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="studio-link-ip-input"
                className="text-xs font-semibold text-slate-200"
              >
                Target Local Network Address
              </label>
              <button
                type="button"
                onClick={() => onTargetIpChange(DEFAULT_STUDIO_LINK_IP)}
                className="text-xs font-mono text-amber-400 hover:text-amber-300 transition-colors"
              >
                Use {DEFAULT_STUDIO_LINK_IP}
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="studio-link-ip-input"
                type="text"
                inputMode="decimal"
                value={targetIp}
                onChange={(e) => onTargetIpChange(e.target.value)}
                placeholder="192.168.1.100"
                className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0B0D10] border border-[#232833] text-sm font-mono tabular-nums text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
              />
              <button
                type="button"
                disabled={!isTargetIpValid || !isWebRtcSupported}
                onClick={() => void onStartBroadcast(targetIp)}
                className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                  role === 'broadcaster' && connectionState === 'broadcasting'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                }`}
              >
                <Radio className="w-4 h-4" />
                <span>Broadcast Address</span>
              </button>
              <button
                type="button"
                disabled={!isTargetIpValid || !isWebRtcSupported}
                onClick={() => void onScanForAddress(targetIp, true)}
                className={`min-h-[44px] px-4 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                  role === 'scanner' && connectionState === 'discovering'
                    ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                    : 'bg-[#1B2028] hover:bg-[#252B36] border-[#2A313E] text-slate-100'
                }`}
              >
                <Search className="w-4 h-4 text-amber-400" />
                <span>Scan for Address</span>
              </button>
            </div>

            {!isTargetIpValid && (
              <p className="text-xs text-rose-400">
                Enter a valid IPv4 address such as <code className="font-mono">192.168.1.100</code>.
              </p>
            )}

            <p className="text-xs text-slate-400 leading-relaxed">
              Broadcast from your studio device or scan from another device to complete a real WebRTC{' '}
              <code className="text-slate-200 font-mono">RTCPeerConnection</code> SDP/ICE handshake for{' '}
              <span className="font-mono text-amber-300 tabular-nums">{cleanIp}</span> (syncing{' '}
              <span className="text-slate-200">{activeTrackTitle}</span> at{' '}
              <span className="font-mono tabular-nums text-slate-200">{studioBpm} BPM</span>).
            </p>
          </div>

          {/* WebRTC Handshake Stages */}
          <div className="pt-3 border-t border-[#232833] space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200">WebRTC Peer Connection Handshake</span>
              <span className="font-mono text-slate-400 tabular-nums">
                {iceSummary.candidateCount} ICE candidates
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {HANDSHAKE_STEPS.map((step, index) => {
                const reached = currentRank >= index;
                const active = handshakeStage === step.id && !isConnected;
                return (
                  <div
                    key={step.id}
                    className={`px-2.5 py-2 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 ${
                      reached
                        ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                        : active
                        ? 'bg-amber-500/10 border-amber-500/35 text-amber-300'
                        : 'bg-[#0B0D10] border-[#232833] text-slate-500'
                    }`}
                  >
                    <span className="font-mono tabular-nums">{index + 1}.</span>
                    <span className="truncate">{step.label}</span>
                  </div>
                );
              })}
            </div>

            {/* ICE & Direct LAN Probe Summary */}
            <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                Local ICE IPs:{' '}
                <strong className="font-mono text-slate-200 tabular-nums">
                  {iceSummary.localIps.length > 0
                    ? iceSummary.localIps.join(', ')
                    : iceSummary.mdnsCount > 0
                    ? `mDNS privacy-masked (${iceSummary.mdnsCount})`
                    : 'Not gathered yet'}
                </strong>
              </span>
              {iceSummary.srflxIps.length > 0 && (
                <span>
                  STUN Mapped:{' '}
                  <strong className="font-mono text-slate-200 tabular-nums">
                    {iceSummary.srflxIps.join(', ')}
                  </strong>
                </span>
              )}
              {directProbe.detail && (
                <span>
                  LAN Probe: <strong className="text-slate-300">{directProbe.detail}</strong>
                </span>
              )}
            </div>
          </div>

          {/* Discovered Peers List */}
          <div className="pt-3 border-t border-[#232833] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-200">
                Discovered Peers on {cleanIp} ({discoveredPeers.length})
              </span>
              <div className="flex items-center gap-2">
                {!isConnected && (
                  <button
                    type="button"
                    disabled={!isTargetIpValid || !isWebRtcSupported}
                    onClick={() => void onConnectLoopback(targetIp)}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-[11px] font-medium text-amber-300 whitespace-nowrap disabled:opacity-50"
                  >
                    Run Local Loopback Handshake
                  </button>
                )}
              </div>
            </div>

            {discoveredPeers.length === 0 ? (
              <div className="p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-400 leading-relaxed">
                No external SoundDeck peer is currently broadcasting for <code className="font-mono text-amber-300">{cleanIp}</code>. Open the pairing link below on another device or tab and tap Broadcast, or run a local WebRTC loopback handshake to verify the connection on this machine.
              </div>
            ) : (
              <div className="space-y-2">
                {[...broadcasters, ...otherPeers].map((peer) => (
                  <div
                    key={peer.peerId}
                    className="p-3 rounded-xl bg-[#0B0D10] border border-[#232833] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100 flex items-center gap-2">
                        <Wifi className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span className="truncate">{peer.deviceLabel}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5 truncate">
                        {peer.role === 'broadcaster' ? 'Broadcaster' : 'Scanner'} · {peer.targetIp}
                        {peer.discoveredLocalIps.length > 0
                          ? ` · ICE ${peer.discoveredLocalIps[0]}`
                          : ''}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void onConnectToPeer(peer)}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold whitespace-nowrap shrink-0"
                    >
                      Handshake WebRTC
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Cross-Device Pairing Link & QR */}
          <div className="pt-3 border-t border-[#232833] flex flex-col sm:flex-row items-center gap-4">
            <div className="p-2 rounded-xl bg-white shrink-0">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR Code to connect ${cleanIp}`}
                  className="w-28 h-28 block"
                />
              ) : (
                <div className="w-28 h-28 flex items-center justify-center text-[11px] text-slate-900">
                  Loading QR...
                </div>
              )}
            </div>

            <div className="flex-1 min-w-0 space-y-2 text-center sm:text-left">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-amber-400" />
                  <span>Pair Second Device ({cleanIp})</span>
                </span>
                <div className="inline-flex rounded-lg p-0.5 bg-[#0B0D10] border border-[#232833]">
                  <button
                    type="button"
                    onClick={() => setQrMode('broadcast')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                      qrMode === 'broadcast'
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    Broadcast Mode
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrMode('scan')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                      qrMode === 'scan'
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    Scan Mode
                  </button>
                </div>
              </div>

              <p className="text-xs text-slate-400 leading-relaxed">
                Open this link on your machine at <code className="font-mono text-amber-300">{cleanIp}</code> (or a second browser tab) to auto-join the WebRTC handshake room.
              </p>

              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyTextSafely(inviteUrl);
                    if (ok) {
                      setCopiedInvite(true);
                      window.setTimeout(() => setCopiedInvite(false), 2000);
                    }
                  }}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-slate-100 flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  {copiedInvite ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-amber-400" />
                  )}
                  <span>{copiedInvite ? 'Copied Link' : 'Copy Pairing Link'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
