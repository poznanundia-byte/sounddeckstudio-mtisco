import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { User } from 'firebase/auth';
import {
  Camera,
  CupSoda,
  Eye,
  Heart,
  ListMusic,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  Play,
  Radio,
  Send,
  Square,
  SwitchCamera,
  Trash2,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { SavedMusicProject } from '../../firebase';
import {
  deleteSoundDeckMessage,
  sendSoundDeckMessage,
  subscribeLiveRoomMessages,
  type SoundDeckSocialMessage,
} from '../../services/sounddeckSocial';
import {
  LIVE_REACTION_OPTIONS,
  type CameraFacingMode,
  type LiveFloatingReaction,
  type LiveReactionEmoji,
  type LiveRoomSummary,
  type ViewerConnectionState,
} from '../../hooks/useWebRtcLiveStream';
import { SoundDeckCollaborativePlaylist } from './SoundDeckCollaborativePlaylist';
import { formatRelativeTime } from './SoundDeckSocialTypes';
import { SoundDeckEmojiPicker } from './SoundDeckEmojiPicker';

const LIVE_CATEGORIES = [
  'General',
  'Vlog & Life',
  'Tech & Dev',
  'Gaming',
  'Q&A',
  'Music & Audio',
  'News & Events',
] as const;

interface SoundDeckLiveBroadcastViewProps {
  user: User | null;
  currentUserName: string;
  currentUserAvatar?: string;
  wsConnected: boolean;
  liveRooms: LiveRoomSummary[];
  localStream: MediaStream | null;
  hostedRoom: LiveRoomSummary | null;
  facingMode: CameraFacingMode;
  micEnabled: boolean;
  cameraEnabled: boolean;
  isScreenSharing: boolean;
  mediaError: string | null;
  startingPreview: boolean;
  goingLive: boolean;
  watchingRoom: LiveRoomSummary | null;
  remoteStream: MediaStream | null;
  viewerState: ViewerConnectionState;
  floatingReactions: LiveFloatingReaction[];
  totalReactionsCount: number;
  onStartCameraPreview: () => Promise<MediaStream | null>;
  onStopLocalMediaTracks: () => void;
  onSwitchCameraFacing: () => Promise<void>;
  onStartScreenShare: () => Promise<MediaStream | null>;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onGoLive: (params: { title: string; category: string }) => Promise<string | null>;
  onStopBroadcast: () => void;
  onJoinStream: (room: LiveRoomSummary) => void;
  onLeaveStream: () => void;
  onSendLiveReaction: (emoji: LiveReactionEmoji) => void;
  onClearMediaError: () => void;
  onAnnounceLiveInFeed?: (title: string, category: string) => Promise<void>;
  onSupportCreator?: (recipientName: string) => void;
  onOpenAuth: () => void;
  peerId?: string;
  projects?: SavedMusicProject[];
  onAddPlaylistTrack?: (payload: {
    title: string;
    artistName: string;
    genre: string;
    style: string;
    bpm: number;
  }) => boolean;
  onTogglePlaylistUpvote?: (trackId: string) => boolean;
  onControlPlaylist?: (
    action: 'play' | 'pause' | 'next' | 'select' | 'remove' | 'rename',
    opts?: { trackId?: string; playlistTitle?: string }
  ) => boolean;
}

function formatElapsedDuration(startedAtMs: number, nowMs: number): string {
  const totalSeconds = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function SoundDeckLiveBroadcastView({
  user,
  currentUserName,
  currentUserAvatar,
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
  onStartCameraPreview,
  onStopLocalMediaTracks,
  onSwitchCameraFacing,
  onStartScreenShare,
  onToggleMic,
  onToggleCamera,
  onGoLive,
  onStopBroadcast,
  onJoinStream,
  onLeaveStream,
  onSendLiveReaction,
  onClearMediaError,
  onAnnounceLiveInFeed,
  onSupportCreator,
  onOpenAuth,
  peerId,
  projects = [],
  onAddPlaylistTrack,
  onTogglePlaylistUpvote,
  onControlPlaylist,
}: SoundDeckLiveBroadcastViewProps) {
  const [studioOpen, setStudioOpen] = useState(false);
  const [streamTitle, setStreamTitle] = useState('');
  const [streamCategory, setStreamCategory] = useState<string>('General');
  const [announceInFeed, setAnnounceInFeed] = useState(false);
  const [viewerMuted, setViewerMuted] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [rightPanelTab, setRightPanelTab] = useState<'chat' | 'playlist'>('chat');

  // Live side-channel chat state
  const [liveChatMessages, setLiveChatMessages] = useState<SoundDeckSocialMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [sendingChat, setSendingChat] = useState(false);

  const stageVideoRef = useRef<HTMLVideoElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  const isHostMode = Boolean(hostedRoom || studioOpen);
  const activeStageRoom = hostedRoom || watchingRoom;
  const activeMediaStream = isHostMode ? localStream : remoteStream;
  const canScreenShare =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function');

  // Tick elapsed duration every second when a live room is active
  useEffect(() => {
    if (!activeStageRoom) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeStageRoom]);

  // Bind MediaStream to stage <video>
  useEffect(() => {
    const videoEl = stageVideoRef.current;
    if (!videoEl) return;
    if (videoEl.srcObject !== activeMediaStream) {
      videoEl.srcObject = activeMediaStream || null;
    }
    if (activeMediaStream) {
      void videoEl.play().catch(() => {});
    }
  }, [activeMediaStream, isHostMode, watchingRoom]);

  // Subscribe to Firestore real-time side-channel chat for the active room
  useEffect(() => {
    if (!activeStageRoom?.roomId || !user?.uid) {
      setLiveChatMessages([]);
      return;
    }
    const unsub = subscribeLiveRoomMessages(activeStageRoom.roomId, setLiveChatMessages);
    return () => unsub();
  }, [activeStageRoom?.roomId, user?.uid]);

  // Auto-scroll live chat to newest message
  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [liveChatMessages.length]);

  const handleOpenGoLiveStudio = async () => {
    if (!user?.uid) {
      onOpenAuth();
      return;
    }
    if (watchingRoom) {
      onLeaveStream();
    }
    setStudioOpen(true);
    onClearMediaError();
    if (!localStream) {
      await onStartCameraPreview();
    }
  };

  const handleClosePreviewStudio = () => {
    if (hostedRoom) {
      onStopBroadcast();
    } else {
      onStopLocalMediaTracks();
    }
    setStudioOpen(false);
    onClearMediaError();
  };

  const handleStartLive = async () => {
    if (!user?.uid) {
      onOpenAuth();
      return;
    }
    const cleanTitle = streamTitle.trim() || `${currentUserName}'s Live Stream`;
    const createdRoomId = await onGoLive({
      title: cleanTitle,
      category: streamCategory,
    });
    if (createdRoomId && announceInFeed && onAnnounceLiveInFeed) {
      void onAnnounceLiveInFeed(cleanTitle, streamCategory).catch(() => {});
    }
  };

  const handleSendChatText = async (overrideText?: string) => {
    if (!user?.uid) {
      onOpenAuth();
      return;
    }
    if (!activeStageRoom?.roomId) return;
    const textToSend = (overrideText ?? chatDraft).trim();
    if (!textToSend) return;

    setSendingChat(true);
    try {
      await sendSoundDeckMessage({
        roomId: activeStageRoom.roomId,
        roomType: 'channel',
        senderId: user.uid,
        senderName: currentUserName,
        senderAvatar: currentUserAvatar,
        text: textToSend,
        participants: [],
        isPublicChannel: true,
      });
      if (!overrideText) {
        setChatDraft('');
      }
    } finally {
      setSendingChat(false);
    }
  };

  const showStageWorkspace = Boolean(hostedRoom || watchingRoom || studioOpen);
  const otherLiveRooms = liveRooms.filter((r) => r.roomId !== hostedRoom?.roomId);

  return (
    <div className="space-y-4">
      {/* Dedicated Live Header */}
      <div className="rounded-xl border border-[#232833] bg-[#13161B] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-emerald-400">
            <Radio className="w-4 h-4 shrink-0" />
            <span>SoundDeck Live · WebRTC Video Broadcasting</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="text-slate-300 tabular-nums">
              {liveRooms.length} {liveRooms.length === 1 ? 'stream' : 'streams'} live
            </span>
          </div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-slate-100">
            Go Live from Phone or Desktop
          </h2>
          <p className="text-xs text-slate-400">
            Stream camera, mic, or screen directly over WebRTC with live viewer counts and Google-synced side chat.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {hostedRoom ? (
            <button
              type="button"
              onClick={handleClosePreviewStudio}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>End Broadcast</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleOpenGoLiveStudio}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
            >
              <Camera className="w-4 h-4" />
              <span>Go Live</span>
            </button>
          )}
        </div>
      </div>

      {/* Media / Signaling Error Alert */}
      {mediaError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-center justify-between gap-3">
          <span>{mediaError}</span>
          <button
            type="button"
            onClick={onClearMediaError}
            aria-label="Dismiss camera error"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-rose-200 hover:bg-rose-500/20"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Active Broadcast / Viewer Stage + Side-Channel Live Chat */}
      {showStageWorkspace && (
        <div className="rounded-xl border border-[#232833] bg-[#13161B] overflow-hidden grid grid-cols-1 xl:grid-cols-12">
          {/* Video Stage */}
          <div className="xl:col-span-8 flex flex-col bg-black min-w-0">
            <div className="relative aspect-video bg-[#080A0D] flex items-center justify-center overflow-hidden">
              <video
                ref={stageVideoRef}
                autoPlay
                playsInline
                muted={isHostMode || viewerMuted}
                className={`w-full h-full object-cover ${
                  isHostMode && facingMode === 'user' && !isScreenSharing ? '-scale-x-100' : ''
                }`}
              />

              {/* Fallback Visual States */}
              {isHostMode && !localStream && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center bg-[#0B0D10]">
                  <Camera className="w-10 h-10 text-slate-500" />
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-slate-200">
                      {startingPreview ? 'Starting camera preview...' : 'Camera preview unavailable'}
                    </div>
                    <p className="text-xs text-slate-400 max-w-sm">
                      Allow camera/microphone permissions or share your screen to broadcast live.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      disabled={startingPreview}
                      onClick={() => void onStartCameraPreview()}
                      className="min-h-[44px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
                    >
                      Enable Camera &amp; Mic
                    </button>
                    {canScreenShare && (
                      <button
                        type="button"
                        onClick={() => void onStartScreenShare()}
                        className="min-h-[44px] px-4 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2C3342] text-slate-100 text-xs font-medium"
                      >
                        Share Screen Instead
                      </button>
                    )}
                  </div>
                </div>
              )}

              {isHostMode && localStream && !cameraEnabled && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0B0D10]/95 text-center p-4">
                  <VideoOff className="w-8 h-8 text-slate-400" />
                  <span className="text-xs font-medium text-slate-300">
                    Camera paused {micEnabled ? '· Microphone live' : '· Audio muted'}
                  </span>
                </div>
              )}

              {!isHostMode && watchingRoom && viewerState === 'connecting' && !remoteStream?.getTracks().length && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0B0D10]/90 text-center p-4">
                  <Radio className="w-8 h-8 text-emerald-400" />
                  <div className="text-xs font-medium text-slate-200">
                    Connecting WebRTC stream from {watchingRoom.hostName}...
                  </div>
                </div>
              )}

              {!isHostMode && watchingRoom && viewerState === 'ended' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0B0D10]/95 text-center p-6">
                  <div className="text-sm font-semibold text-slate-100">
                    {watchingRoom.hostName} ended the live broadcast
                  </div>
                  <button
                    type="button"
                    onClick={onLeaveStream}
                    className="min-h-[44px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
                  >
                    Back to Live Streams
                  </button>
                </div>
              )}

              {/* Floating Live Emoji Reactions Overlay (Streamer & Viewers) */}
              {activeStageRoom && viewerState !== 'ended' && (
                <div
                  aria-live="off"
                  className="pointer-events-none absolute inset-0 overflow-hidden z-10"
                >
                  {floatingReactions.map((reaction) => (
                    <div
                      key={reaction.id}
                      style={
                        {
                          right: `${reaction.xPercent}%`,
                          bottom: '18px',
                          '--reaction-drift': `${reaction.driftPx}px`,
                        } as CSSProperties
                      }
                      className="live-reaction-float absolute flex flex-col items-center gap-0.5 select-none"
                    >
                      <span className="text-2xl sm:text-3xl leading-none drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
                        {reaction.emoji}
                      </span>
                      {!reaction.isOwn && (
                        <span className="text-[10px] font-medium text-white/95 bg-black/55 px-1.5 py-0.5 rounded-full backdrop-blur-sm max-w-[92px] truncate">
                          {reaction.senderName}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Top-Left Live HUD Overlay */}
              <div className="absolute top-3 left-3 z-20 flex flex-wrap items-center gap-2 pointer-events-none">
                {activeStageRoom && viewerState !== 'ended' ? (
                  <>
                    <span className="px-2.5 py-1 rounded-md bg-rose-600 text-white text-[11px] font-bold tracking-wider uppercase flex items-center gap-1.5 shadow">
                      <span className="w-2 h-2 rounded-full bg-white animate-pulse" aria-hidden="true" />
                      LIVE
                    </span>
                    <span className="px-2.5 py-1 rounded-md bg-black/75 backdrop-blur-sm text-emerald-300 text-[11px] font-mono font-semibold tabular-nums flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {activeStageRoom.viewerCount}{' '}
                        {activeStageRoom.viewerCount === 1 ? 'viewer' : 'viewers'}
                      </span>
                    </span>
                    <span className="px-2.5 py-1 rounded-md bg-black/75 backdrop-blur-sm text-slate-200 text-[11px] font-mono tabular-nums">
                      {formatElapsedDuration(activeStageRoom.startedAtMs, nowMs)}
                    </span>
                    {totalReactionsCount > 0 && (
                      <span className="px-2.5 py-1 rounded-md bg-black/75 backdrop-blur-sm text-rose-300 text-[11px] font-mono font-semibold tabular-nums flex items-center gap-1">
                        <Heart className="w-3 h-3 fill-current shrink-0" />
                        <span>{totalReactionsCount}</span>
                      </span>
                    )}
                  </>
                ) : (
                  <span className="px-2.5 py-1 rounded-md bg-black/75 backdrop-blur-sm text-amber-300 text-[11px] font-semibold">
                    Camera Preview · Ready to Go Live
                  </span>
                )}
              </div>

              {/* Top-Right Close Stage Button */}
              <button
                type="button"
                onClick={isHostMode ? handleClosePreviewStudio : onLeaveStream}
                aria-label={isHostMode ? 'Close broadcast studio' : 'Leave live stream'}
                className="absolute top-3 right-3 z-20 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-black/70 hover:bg-black text-white transition-colors"
              >
                <X className="w-4 h-4" />
              </button>

              {/* Quick Floating Heart Burst Trigger on Stage Bottom-Right */}
              {activeStageRoom && viewerState !== 'ended' && (
                <button
                  type="button"
                  onClick={() => onSendLiveReaction('❤️')}
                  aria-label="Send live heart reaction"
                  className="absolute bottom-3 right-3 z-20 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-rose-600/90 hover:bg-rose-500 active:scale-90 text-white shadow-lg transition-transform"
                >
                  <Heart className="w-5 h-5 fill-current" />
                </button>
              )}
            </div>

            {/* Interactive Live Reaction Bar */}
            {activeStageRoom && viewerState !== 'ended' && (
              <div className="px-4 py-2.5 bg-[#0F1216] border-t border-[#232833] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="text-[11px] font-medium text-slate-400">
                    Live Reactions
                    {totalReactionsCount > 0 && (
                      <span className="ml-2 text-slate-300 font-mono tabular-nums">
                        · {totalReactionsCount} sent
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRightPanelTab('playlist')}
                    className="px-2.5 py-1 rounded-md bg-[#13161B] hover:bg-[#1E2430] border border-[#232833] text-[11px] font-medium text-amber-300 flex items-center gap-1.5 tabular-nums whitespace-nowrap transition-colors"
                  >
                    <ListMusic className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {(activeStageRoom.playlistQueue?.length || 0) > 0
                        ? `Queue (${activeStageRoom.playlistQueue?.length}) · Vote Next Track`
                        : 'Open Collab Queue'}
                    </span>
                  </button>
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto">
                  {LIVE_REACTION_OPTIONS.map((option) => (
                    <button
                      key={option.emoji}
                      type="button"
                      onClick={() => onSendLiveReaction(option.emoji)}
                      aria-label={`Send ${option.label} live reaction`}
                      className="min-h-[44px] min-w-[44px] px-2.5 rounded-lg bg-[#13161B] hover:bg-[#1E2430] active:scale-90 border border-[#232833] hover:border-amber-500/40 text-lg flex items-center justify-center transition-transform shrink-0"
                    >
                      <span aria-hidden="true">{option.emoji}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Stage Controls & Metadata Bar */}
            <div className="p-4 bg-[#13161B] border-t border-[#232833] space-y-3">
              {isHostMode && !hostedRoom ? (
                /* Pre-Live Setup Form */
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="sm:col-span-2">
                      <label htmlFor="live-stream-title" className="sr-only">
                        Broadcast Title
                      </label>
                      <input
                        id="live-stream-title"
                        type="text"
                        value={streamTitle}
                        onChange={(e) => setStreamTitle(e.target.value)}
                        maxLength={120}
                        placeholder="What are you streaming today? (e.g. Late night Q&A, Street vlog, Tech demo)"
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label htmlFor="live-stream-category" className="sr-only">
                        Category
                      </label>
                      <select
                        id="live-stream-category"
                        value={streamCategory}
                        onChange={(e) => setStreamCategory(e.target.value)}
                        className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
                      >
                        {LIVE_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={onToggleMic}
                        disabled={!localStream}
                        className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                          micEnabled
                            ? 'bg-[#0B0D10] border-[#232833] text-slate-200 hover:bg-[#1B2028]'
                            : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                        }`}
                      >
                        {micEnabled ? <Mic className="w-4 h-4 text-emerald-400" /> : <MicOff className="w-4 h-4" />}
                        <span>{micEnabled ? 'Mic On' : 'Mic Muted'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={onToggleCamera}
                        disabled={!localStream}
                        className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                          cameraEnabled
                            ? 'bg-[#0B0D10] border-[#232833] text-slate-200 hover:bg-[#1B2028]'
                            : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                        }`}
                      >
                        {cameraEnabled ? (
                          <Video className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <VideoOff className="w-4 h-4" />
                        )}
                        <span>{cameraEnabled ? 'Cam On' : 'Cam Off'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void onSwitchCameraFacing()}
                        disabled={startingPreview}
                        className="min-h-[44px] px-3 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap transition-colors"
                      >
                        <SwitchCamera className="w-4 h-4 text-amber-400" />
                        <span>{facingMode === 'user' ? 'Front Cam' : 'Back Cam'}</span>
                      </button>

                      {canScreenShare && (
                        <button
                          type="button"
                          onClick={() =>
                            void (isScreenSharing ? onStartCameraPreview() : onStartScreenShare())
                          }
                          className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                            isScreenSharing
                              ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                              : 'bg-[#0B0D10] border-[#232833] text-slate-200 hover:bg-[#1B2028]'
                          }`}
                        >
                          <MonitorUp className="w-4 h-4" />
                          <span>{isScreenSharing ? 'Back to Cam' : 'Share Screen'}</span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      {onAnnounceLiveInFeed && (
                        <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={announceInFeed}
                            onChange={(e) => setAnnounceInFeed(e.target.checked)}
                            className="rounded border-[#2C3342] bg-[#0B0D10] text-emerald-500 focus:ring-0"
                          />
                          <span>Share to Feed</span>
                        </label>
                      )}
                      <button
                        type="button"
                        disabled={goingLive || !wsConnected}
                        onClick={handleStartLive}
                        className="min-h-[44px] px-5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold flex items-center gap-2 whitespace-nowrap transition-colors"
                      >
                        <Radio className="w-4 h-4" />
                        <span>{goingLive ? 'Starting Live...' : 'Start Broadcast'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : activeStageRoom ? (
                /* Active Broadcaster OR Viewer Control Bar */
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-[#0B0D10] border border-[#2C3342] overflow-hidden flex items-center justify-center text-sm font-semibold text-amber-300 shrink-0">
                      {activeStageRoom.hostAvatar ? (
                        <img
                          src={activeStageRoom.hostAvatar}
                          alt={activeStageRoom.hostName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        activeStageRoom.hostName.slice(0, 1).toUpperCase()
                      )}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-100 truncate">
                        {activeStageRoom.title}
                      </h3>
                      <div className="text-xs text-slate-400 flex items-center gap-2 truncate tabular-nums">
                        <span className="text-slate-200 font-medium">{activeStageRoom.hostName}</span>
                        <span aria-hidden="true">·</span>
                        <span>{activeStageRoom.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-400 font-medium">
                          {activeStageRoom.viewerCount}{' '}
                          {activeStageRoom.viewerCount === 1 ? 'viewer' : 'viewers'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {hostedRoom ? (
                      <>
                        <button
                          type="button"
                          onClick={onToggleMic}
                          className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
                            micEnabled
                              ? 'bg-[#0B0D10] border-[#232833] text-slate-200'
                              : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                          }`}
                        >
                          {micEnabled ? <Mic className="w-4 h-4 text-emerald-400" /> : <MicOff className="w-4 h-4" />}
                          <span>{micEnabled ? 'Mic' : 'Muted'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={onToggleCamera}
                          className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
                            cameraEnabled
                              ? 'bg-[#0B0D10] border-[#232833] text-slate-200'
                              : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                          }`}
                        >
                          {cameraEnabled ? <Video className="w-4 h-4 text-emerald-400" /> : <VideoOff className="w-4 h-4" />}
                          <span>{cameraEnabled ? 'Cam' : 'Off'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void onSwitchCameraFacing()}
                          className="min-h-[44px] px-3 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <SwitchCamera className="w-4 h-4 text-amber-400" />
                          <span>Flip</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleClosePreviewStudio}
                          className="min-h-[44px] px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Square className="w-3.5 h-3.5 fill-current" />
                          <span>End</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setViewerMuted((prev) => !prev)}
                          className="min-h-[44px] px-3 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
                        >
                          {viewerMuted ? (
                            <VolumeX className="w-4 h-4 text-rose-400" />
                          ) : (
                            <Volume2 className="w-4 h-4 text-emerald-400" />
                          )}
                          <span>{viewerMuted ? 'Unmute' : 'Audio On'}</span>
                        </button>
                        {onSupportCreator && (
                          <button
                            type="button"
                            onClick={() => onSupportCreator(activeStageRoom.hostName)}
                            className="min-h-[44px] px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <CupSoda className="w-4 h-4" />
                            <span>Support</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={onLeaveStream}
                          className="min-h-[44px] px-3.5 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-300 whitespace-nowrap"
                        >
                          Leave
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {/* Side-Channel Real-Time Live Chat & Collaborative Stream Playlist */}
          <aside className="xl:col-span-4 border-t xl:border-t-0 xl:border-l border-[#232833] bg-[#0F1216] flex flex-col min-h-[380px]">
            <div className="p-2 border-b border-[#232833] bg-[#13161B] grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setRightPanelTab('chat')}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors tabular-nums ${
                  rightPanelTab === 'chat'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-[#0B0D10] text-slate-300 hover:bg-[#1B2028] border border-[#232833]'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                <span>Live Chat</span>
                {activeStageRoom && (
                  <span className="text-[11px] font-mono opacity-80">
                    ({liveChatMessages.length})
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setRightPanelTab('playlist')}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors tabular-nums ${
                  rightPanelTab === 'playlist'
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-[#0B0D10] text-slate-300 hover:bg-[#1B2028] border border-[#232833]'
                }`}
              >
                <ListMusic className="w-3.5 h-3.5 shrink-0" />
                <span>Collab Queue</span>
                {activeStageRoom && (
                  <span className="text-[11px] font-mono opacity-80">
                    ({activeStageRoom.playlistQueue?.length || 0})
                  </span>
                )}
              </button>
            </div>

            {rightPanelTab === 'playlist' ? (
              <div className="flex-1 p-3 overflow-y-auto">
                {!activeStageRoom ? (
                  <div className="h-full flex items-center justify-center text-center text-xs text-slate-400 px-4 py-10">
                    Start your broadcast to unlock the real-time collaborative playlist queue where viewers upvote tracks.
                  </div>
                ) : (
                  <SoundDeckCollaborativePlaylist
                    mode="live"
                    title={
                      activeStageRoom.playlistTitle ||
                      `${activeStageRoom.hostName}'s Stream Queue`
                    }
                    currentUserId={user?.uid}
                    currentUserName={currentUserName}
                    voterIdentityKey={user?.uid || peerId || 'guest'}
                    isHost={Boolean(hostedRoom)}
                    projects={projects}
                    compact
                    onRequireAuth={onOpenAuth}
                    liveQueue={activeStageRoom.playlistQueue || []}
                    liveCurrentTrackId={activeStageRoom.currentTrackId || null}
                    liveIsPlaying={Boolean(activeStageRoom.isPlayingPlaylist)}
                    onLiveAddTrack={onAddPlaylistTrack}
                    onLiveToggleUpvote={onTogglePlaylistUpvote}
                    onLiveControl={onControlPlaylist}
                  />
                )}
              </div>
            ) : (
              <>
                <div className="px-4 py-2 border-b border-[#232833] flex items-center justify-between gap-2 text-[11px] text-slate-400">
                  <span className="truncate">
                    {activeStageRoom
                      ? `${activeStageRoom.viewerCount} watching · Google-synced chat`
                      : 'Chat opens once broadcast starts'}
                  </span>
                  {activeStageRoom && (
                    <span className="font-mono text-emerald-400 tabular-nums shrink-0">
                      {liveChatMessages.length} msgs
                    </span>
                  )}
                </div>

                <div
                  ref={chatScrollRef}
                  className="flex-1 p-3.5 overflow-y-auto space-y-2.5 max-h-[340px] xl:max-h-[380px]"
                >
                  {!activeStageRoom ? (
                    <div className="h-full flex items-center justify-center text-center text-xs text-slate-400 px-4 py-8">
                      Start your broadcast to open the real-time viewer chat channel.
                    </div>
                  ) : !user?.uid ? (
                    <div className="h-full flex flex-col items-center justify-center text-center gap-3 px-4 py-8">
                      <p className="text-xs text-slate-300">
                        Sign in with Google to view and send messages in this live chat.
                      </p>
                      <button
                        type="button"
                        onClick={onOpenAuth}
                        className="min-h-[44px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
                      >
                        Sign In with Google
                      </button>
                    </div>
                  ) : liveChatMessages.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-center text-xs text-slate-400 px-4 py-8">
                      Live chat is open. Say hello!
                    </div>
                  ) : (
                    liveChatMessages.map((msg) => {
                      const isMine = msg.senderId === user.uid;
                      const isBroadcaster = msg.senderId === activeStageRoom.hostUid;
                      return (
                        <div key={msg.id} className="group flex items-start gap-2 text-xs">
                          <div className="w-6 h-6 rounded-full bg-[#13161B] border border-[#2C3342] overflow-hidden flex items-center justify-center text-[10px] font-semibold text-amber-300 shrink-0 mt-0.5">
                            {msg.senderAvatar ? (
                              <img
                                src={msg.senderAvatar}
                                alt={msg.senderName}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              msg.senderName.slice(0, 1).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`font-semibold truncate ${
                                  isBroadcaster ? 'text-emerald-400' : 'text-amber-300'
                                }`}
                              >
                                {msg.senderName}
                              </span>
                              {isBroadcaster && (
                                <span className="text-[10px] font-mono text-emerald-300 shrink-0">
                                  HOST
                                </span>
                              )}
                              <span className="text-[10px] text-slate-500 shrink-0">
                                {formatRelativeTime(msg.createdAtMs)}
                              </span>
                              {isMine && (
                                <button
                                  type="button"
                                  onClick={() => void deleteSoundDeckMessage(msg.id)}
                                  aria-label="Delete message"
                                  className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-rose-400 ml-auto transition-opacity"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                            <p className="text-slate-200 leading-snug break-words">{msg.text}</p>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {activeStageRoom && (
                  <div className="p-3 border-t border-[#232833] space-y-2 bg-[#13161B]">
                    {user?.uid && (
                      <div className="flex items-center gap-1.5 overflow-x-auto">
                        {['🔥', '👏', '🙌', '❤️'].map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            disabled={sendingChat}
                            onClick={() => void handleSendChatText(emoji)}
                            className="px-2.5 py-1 rounded-md bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs transition-colors"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <SoundDeckEmojiPicker
                        align="left"
                        direction="up"
                        buttonLabel="Insert emoji in live chat"
                        onSelectEmoji={(em) => setChatDraft((prev) => `${prev}${em}`)}
                      />
                      <input
                        type="text"
                        value={chatDraft}
                        onChange={(e) => setChatDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void handleSendChatText();
                          }
                        }}
                        disabled={!user?.uid || sendingChat}
                        maxLength={1200}
                        placeholder={
                          user?.uid ? 'Message the live stream...' : 'Sign in with Google to chat'
                        }
                        className="flex-1 min-h-[44px] px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500 disabled:opacity-60"
                      />
                      <button
                        type="button"
                        disabled={!user?.uid || sendingChat || !chatDraft.trim()}
                        onClick={() => void handleSendChatText()}
                        aria-label="Send live chat message"
                        className="min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 text-xs font-bold flex items-center justify-center transition-colors"
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </aside>
        </div>
      )}

      {/* Live Streams Directory */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-sm font-semibold text-slate-100">
            Active Live Broadcasts ({otherLiveRooms.length})
          </h3>
          <span className="text-[11px] text-slate-400 tabular-nums">
            {wsConnected ? 'WebRTC signaling connected' : 'Connecting signaling...'}
          </span>
        </div>

        {otherLiveRooms.length === 0 ? (
          <div className="rounded-xl border border-[#232833] bg-[#13161B] p-8 text-center space-y-3">
            <Radio className="w-8 h-8 text-slate-500 mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-100">
                {hostedRoom
                  ? 'You are currently the active live broadcaster'
                  : 'No live broadcasts are streaming right now'}
              </p>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                {hostedRoom
                  ? 'Share your room with friends or open another device to watch your WebRTC feed live.'
                  : 'Tap Go Live to broadcast directly from your phone camera, webcam, or screen with real-time chat.'}
              </p>
            </div>
            {!hostedRoom && !studioOpen && (
              <button
                type="button"
                onClick={handleOpenGoLiveStudio}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold inline-flex items-center gap-2 transition-colors"
              >
                <Camera className="w-4 h-4" />
                <span>Start Broadcast</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {otherLiveRooms.map((room) => {
              const isWatchingThis = watchingRoom?.roomId === room.roomId;
              return (
                <div
                  key={room.roomId}
                  className={`rounded-xl border bg-[#13161B] p-4 flex flex-col justify-between gap-3 transition-colors ${
                    isWatchingThis ? 'border-emerald-500/60' : 'border-[#232833] hover:border-[#323A4A]'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold tracking-wider uppercase flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" aria-hidden="true" />
                        LIVE
                      </span>
                      <span className="text-xs font-mono text-emerald-400 tabular-nums flex items-center gap-1">
                        <Eye className="w-3.5 h-3.5" />
                        <span>
                          {room.viewerCount} {room.viewerCount === 1 ? 'viewer' : 'viewers'}
                        </span>
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-full bg-[#0B0D10] border border-[#2C3342] overflow-hidden flex items-center justify-center text-xs font-semibold text-amber-300 shrink-0">
                        {room.hostAvatar ? (
                          <img
                            src={room.hostAvatar}
                            alt={room.hostName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          room.hostName.slice(0, 1).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 truncate">
                          {room.hostName}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {room.hostHandle} · {room.category}
                        </div>
                      </div>
                    </div>

                    <h4 className="text-sm font-semibold text-slate-100 line-clamp-2">
                      {room.title}
                    </h4>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setStudioOpen(false);
                      onJoinStream(room);
                    }}
                    className={`min-h-[44px] w-full px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                      isWatchingThis
                        ? 'bg-[#1B2028] text-emerald-300 border border-emerald-500/40'
                        : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold'
                    }`}
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>{isWatchingThis ? 'Watching Stream' : 'Watch Live & Chat'}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
