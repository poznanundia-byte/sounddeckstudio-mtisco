import { useEffect, useRef, useState } from 'react';
import { type User } from 'firebase/auth';
import {
  Mic,
  MicOff,
  Radio,
  Users,
  Volume2,
  VolumeX,
  Play,
  Square,
  Hand,
  Plus,
  X,
  Headphones,
  Music2,
  Sliders,
  Sparkles,
  ChevronRight,
  ShieldCheck,
  Disc,
  ArrowLeft,
  AlertCircle,
  QrCode,
} from 'lucide-react';
import { SoundDeckGlobalSoundboard } from './SoundDeckGlobalSoundboard';
import type {
  SoundDeckStudioSpace,
  SoundDeckSpaceCategory,
} from '../../services/sounddeckSocial';
import {
  createStudioSpace,
  joinStudioSpace,
  leaveStudioSpace,
  toggleRaiseHandStudioSpace,
  promoteSpeakerStudioSpace,
  demoteSpeakerStudioSpace,
  toggleStudioSpaceJam,
  endStudioSpace,
  subscribeStudioSpaces,
} from '../../services/sounddeckSocial';
import {
  getAudioContext,
  renderGrooveBuffer,
  type GlobalGrooveStyle,
} from '../../audio/studioAudio';

interface SoundDeckStudioSpacesProps {
  user: User | null;
  onOpenAuth: () => void;
  initialSpaceId?: string | null;
  onSpacesChange?: (spaces: SoundDeckStudioSpace[]) => void;
  onShareSpaceQr?: (spaceId: string) => void;
}

const CATEGORY_LABELS: Record<SoundDeckSpaceCategory, { label: string; color: string }> = {
  jam: { label: 'Live Jam', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  production: { label: 'DAW & Production', color: 'bg-purple-500/20 text-purple-300 border-purple-500/30' },
  listening: { label: 'Listening Party', color: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
  dj: { label: 'DJ Set & Mix', color: 'bg-rose-500/20 text-rose-300 border-rose-500/30' },
  talk: { label: 'Studio Talk', color: 'bg-blue-500/20 text-blue-300 border-blue-500/30' },
  collab: { label: 'Co-Writing Collab', color: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30' },
};

const SEED_STUDIO_SPACES: SoundDeckStudioSpace[] = [
  {
    id: 'seed_space_afro',
    title: 'Afro-House Midnight Jam & Synth Pocket',
    topic: 'Live jamming over 122 BPM sync groove. Plug in your mic or keys and drop in.',
    category: 'jam',
    hostId: 'seed_creator_amara',
    hostName: 'Amara Beats',
    hostHandle: '@amarabeats',
    speakerIds: ['seed_creator_amara', 'seed_creator_kofi'],
    speakersCount: 2,
    listenersCount: 14,
    handRaiseIds: ['listener_tunde'],
    currentBpm: 122,
    grooveStyle: 'afro',
    isJamming: true,
    isLive: true,
    isPublic: true,
    createdAtMs: Date.now() - 45 * 60 * 1000,
    updatedAtMs: Date.now() - 2 * 60 * 1000,
  },
  {
    id: 'seed_space_prod',
    title: 'Vocal Chain DSP & Sub-Bass Alignment',
    topic: 'Discussing dynamic sidechain compression, de-essing, and club master curves.',
    category: 'production',
    hostId: 'seed_creator_kofi',
    hostName: 'Kofi Synth',
    hostHandle: '@kofisynth',
    speakerIds: ['seed_creator_kofi'],
    speakersCount: 1,
    listenersCount: 8,
    handRaiseIds: [],
    currentBpm: 114,
    grooveStyle: 'amapiano',
    isJamming: false,
    isLive: true,
    isPublic: true,
    createdAtMs: Date.now() - 25 * 60 * 1000,
    updatedAtMs: Date.now() - 10 * 60 * 1000,
  },
  {
    id: 'seed_space_dj',
    title: 'Friday Sunset Vinyl & Deck Mix Lounge',
    topic: 'Open decks session test running transitions from Gengetone into UK Garage.',
    category: 'dj',
    hostId: 'seed_creator_zuri',
    hostName: 'DJ Zuri',
    hostHandle: '@djzuri',
    speakerIds: ['seed_creator_zuri'],
    speakersCount: 1,
    listenersCount: 22,
    handRaiseIds: ['listener_elena'],
    currentBpm: 128,
    grooveStyle: 'garage',
    isJamming: true,
    isLive: true,
    isPublic: true,
    createdAtMs: Date.now() - 15 * 60 * 1000,
    updatedAtMs: Date.now() - 1 * 60 * 1000,
  },
];

export function SoundDeckStudioSpaces({
  user,
  onOpenAuth,
  initialSpaceId = null,
  onSpacesChange,
  onShareSpaceQr,
}: SoundDeckStudioSpacesProps) {
  const [spaces, setSpaces] = useState<SoundDeckStudioSpace[]>(SEED_STUDIO_SPACES);
  const [activeSpaceId, setActiveSpaceId] = useState<string | null>(initialSpaceId || null);
  const [categoryFilter, setCategoryFilter] = useState<SoundDeckSpaceCategory | 'all'>('all');
  const [isCreatingSpace, setIsCreatingSpace] = useState(false);

  // New Space Form State
  const [newTitle, setNewTitle] = useState('');
  const [newTopic, setNewTopic] = useState('');
  const [newCategory, setNewCategory] = useState<SoundDeckSpaceCategory>('jam');
  const [newBpm, setNewBpm] = useState(120);
  const [newStyle, setNewStyle] = useState<GlobalGrooveStyle>('afro');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Active Space Local Audio State
  const [isMicOn, setIsMicOn] = useState(false);
  const [micVolume, setMicVolume] = useState(0);
  const [isJamPlaying, setIsJamPlaying] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const jamSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const animFrameRef = useRef<number | null>(null);

  // Notify parent when spaces list updates
  useEffect(() => {
    onSpacesChange?.(spaces);
  }, [spaces, onSpacesChange]);

  // Honor QR deep-link initialSpaceId
  useEffect(() => {
    if (initialSpaceId) {
      setActiveSpaceId(initialSpaceId);
    }
  }, [initialSpaceId]);

  // Subscribe to live Firestore studio spaces
  useEffect(() => {
    const unsub = subscribeStudioSpaces((liveSpaces) => {
      if (liveSpaces.length > 0) {
        // Merge with seed spaces if not already present
        const liveIds = new Set(liveSpaces.map((s) => s.id));
        const filteredSeeds = SEED_STUDIO_SPACES.filter((s) => !liveIds.has(s.id));
        setSpaces([...liveSpaces, ...filteredSeeds]);
      } else {
        setSpaces(SEED_STUDIO_SPACES);
      }
    });

    return () => {
      unsub();
    };
  }, []);

  const activeSpace = spaces.find((s) => s.id === activeSpaceId) || null;
  const isHost = Boolean(user && activeSpace && activeSpace.hostId === user.uid);
  const isSpeaker = Boolean(user && activeSpace && activeSpace.speakerIds.includes(user.uid));
  const hasRaisedHand = Boolean(user && activeSpace && activeSpace.handRaiseIds.includes(user.uid));

  // Audio cleanup on unmount or space switch
  useEffect(() => {
    return () => {
      stopMic();
      stopJamGroove();
    };
  }, [activeSpaceId]);

  // Mic stream handling
  const startMic = async () => {
    try {
      setAudioError(null);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const ctx = getAudioContext();
      audioContextRef.current = ctx;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      analyserRef.current = analyser;

      setIsMicOn(true);

      const checkVolume = () => {
        if (!analyserRef.current) return;
        const data = new Uint8Array(analyserRef.current.frequencyBinCount);
        analyserRef.current.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        setMicVolume(Math.min(100, Math.round((avg / 255) * 100)));
        animFrameRef.current = requestAnimationFrame(checkVolume);
      };
      animFrameRef.current = requestAnimationFrame(checkVolume);
    } catch (err) {
      console.error('Microphone error:', err);
      setAudioError('Microphone permission was denied or not found.');
      setIsMicOn(false);
    }
  };

  const stopMic = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    setIsMicOn(false);
    setMicVolume(0);
  };

  const toggleMic = () => {
    if (isMicOn) {
      stopMic();
    } else {
      startMic();
    }
  };

  // Synchronized Backing Groove Loop
  const playJamGroove = async (style: GlobalGrooveStyle, bpm: number) => {
    try {
      stopJamGroove();
      const ctx = getAudioContext();
      if (ctx.state === 'suspended') await ctx.resume();

      const buffer = await renderGrooveBuffer(style, bpm, 4);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const gain = ctx.createGain();
      gain.gain.value = 0.65;
      source.connect(gain);
      gain.connect(ctx.destination);

      source.start(0);
      jamSourceRef.current = source;
      setIsJamPlaying(true);
    } catch (err) {
      console.error('Failed to play jam groove buffer:', err);
      setIsJamPlaying(false);
    }
  };

  const stopJamGroove = () => {
    if (jamSourceRef.current) {
      try {
        jamSourceRef.current.stop();
        jamSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      jamSourceRef.current = null;
    }
    setIsJamPlaying(false);
  };

  // Join Space
  const handleJoinSpace = async (space: SoundDeckStudioSpace) => {
    setActiveSpaceId(space.id);
    if (!space.id.startsWith('seed_')) {
      await joinStudioSpace(space.id, space.listenersCount);
    }
  };

  // Leave Space
  const handleLeaveSpace = async () => {
    if (activeSpace) {
      stopMic();
      stopJamGroove();
      if (!activeSpace.id.startsWith('seed_') && user) {
        await leaveStudioSpace(
          activeSpace.id,
          activeSpace.listenersCount,
          user.uid,
          activeSpace.speakerIds
        );
      }
    }
    setActiveSpaceId(null);
  };

  // Create Space Submit
  const handleCreateSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    if (!newTitle.trim()) return;

    setIsSubmitting(true);
    try {
      const spaceId = await createStudioSpace({
        title: newTitle.trim(),
        topic: newTopic.trim() || 'Live community audio jamming and music discussion',
        category: newCategory,
        hostId: user.uid,
        hostName: user.displayName || 'Creator',
        hostHandle: `@${(user.displayName || 'creator').toLowerCase().replace(/\s+/g, '')}`,
        hostAvatar: user.photoURL || undefined,
        currentBpm: newBpm,
        grooveStyle: newStyle,
      });

      setIsCreatingSpace(false);
      setNewTitle('');
      setNewTopic('');
      setActiveSpaceId(spaceId);
    } catch (err) {
      console.error('Failed to create space:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Filtered list
  const filteredSpaces = spaces.filter((s) => {
    if (categoryFilter === 'all') return true;
    return s.category === categoryFilter;
  });

  return (
    <div className="space-y-6">
      {/* Active Space Theater View */}
      {activeSpace ? (
        <div className="bg-[#101319] border border-[#232833] rounded-2xl p-5 sm:p-7 shadow-2xl relative overflow-hidden">
          {/* Top Bar */}
          <div className="flex items-center justify-between pb-5 border-b border-[#1f242e] mb-6">
            <button
              onClick={handleLeaveSpace}
              className="flex items-center gap-2 text-xs font-medium text-neutral-400 hover:text-white transition-colors bg-[#181c24] px-3 py-1.5 rounded-lg border border-[#262c38]"
            >
              <ArrowLeft className="w-4 h-4" />
              All Spaces
            </button>

            <div className="flex items-center gap-2 flex-wrap">
              {onShareSpaceQr && (
                <button
                  type="button"
                  onClick={() => onShareSpaceQr(activeSpace.id)}
                  className="flex items-center gap-1.5 text-xs font-medium text-amber-300 hover:text-amber-200 bg-[#181c24] hover:bg-[#202632] px-3 py-1.5 rounded-lg border border-amber-500/35 transition-colors"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>QR Invite</span>
                </button>
              )}
              <span className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30 font-semibold animate-pulse">
                <Radio className="w-3.5 h-3.5 text-rose-400" />
                LIVE STAGE
              </span>
              <span className="text-xs text-neutral-400 flex items-center gap-1.5 bg-[#181c24] px-2.5 py-1 rounded-full border border-[#262c38]">
                <Headphones className="w-3.5 h-3.5 text-cyan-400" />
                {activeSpace.listenersCount} listening
              </span>
            </div>
          </div>

          {/* Space Details */}
          <div className="space-y-2 mb-8">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${
                  CATEGORY_LABELS[activeSpace.category]?.color || 'bg-neutral-800 text-neutral-300'
                }`}
              >
                {CATEGORY_LABELS[activeSpace.category]?.label || activeSpace.category}
              </span>
              {activeSpace.currentBpm && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-[#1c222c] text-amber-300 border border-[#27303e]">
                  🎵 {activeSpace.currentBpm} BPM • {activeSpace.grooveStyle?.toUpperCase()}
                </span>
              )}
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">{activeSpace.title}</h2>
            <p className="text-xs sm:text-sm text-neutral-400 max-w-2xl">{activeSpace.topic}</p>
          </div>

          {audioError && (
            <div className="mb-6 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{audioError}</span>
            </div>
          )}

          {/* Speakers Stage (Podium) */}
          <div className="mb-8">
            <h3 className="text-xs uppercase tracking-wider text-neutral-400 font-bold mb-4 flex items-center gap-2">
              <Mic className="w-3.5 h-3.5 text-emerald-400" />
              Speakers Stage ({activeSpace.speakersCount})
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {activeSpace.speakerIds.map((speakerId, idx) => {
                const isCurrentHost = speakerId === activeSpace.hostId;
                const isCurrentUserSpeaker = user && user.uid === speakerId;
                const isSpeakingNow = isCurrentUserSpeaker && isMicOn && micVolume > 15;

                return (
                  <div
                    key={speakerId}
                    className={`relative p-4 rounded-xl border flex flex-col items-center text-center transition-all ${
                      isSpeakingNow
                        ? 'bg-emerald-950/20 border-emerald-500/50 shadow-lg shadow-emerald-950/50'
                        : 'bg-[#151921] border-[#232936]'
                    }`}
                  >
                    {/* Glowing Speaking Ring */}
                    <div
                      className={`relative w-16 h-16 rounded-full flex items-center justify-center mb-3 transition-all ${
                        isSpeakingNow
                          ? 'ring-4 ring-emerald-500 ring-offset-2 ring-offset-[#101319] scale-105'
                          : 'ring-1 ring-neutral-700'
                      }`}
                    >
                      <div className="w-full h-full rounded-full bg-[#202633] flex items-center justify-center text-lg font-bold text-white overflow-hidden">
                        {isCurrentHost && activeSpace.hostAvatar ? (
                          <img src={activeSpace.hostAvatar} alt="" className="w-full h-full object-cover" />
                        ) : (
                          (isCurrentHost ? activeSpace.hostName : `Speaker ${idx + 1}`)[0]?.toUpperCase()
                        )}
                      </div>

                      {/* Mic Status Badge */}
                      <div
                        className={`absolute -bottom-1 -right-1 w-6 h-6 rounded-full flex items-center justify-center border-2 border-[#101319] ${
                          isCurrentUserSpeaker && isMicOn
                            ? 'bg-emerald-500 text-white'
                            : 'bg-neutral-800 text-neutral-400'
                        }`}
                      >
                        {isCurrentUserSpeaker && isMicOn ? (
                          <Mic className="w-3 h-3" />
                        ) : (
                          <MicOff className="w-3 h-3" />
                        )}
                      </div>
                    </div>

                    <span className="text-xs font-semibold text-white truncate max-w-full">
                      {isCurrentUserSpeaker
                        ? `${user?.displayName || 'You'} (You)`
                        : isCurrentHost
                        ? activeSpace.hostName
                        : `Speaker ${idx + 1}`}
                    </span>
                    <span className="text-[10px] text-neutral-500 truncate max-w-full">
                      {isCurrentHost ? 'Host' : 'Speaker'}
                    </span>

                    {/* Host action to demote speaker */}
                    {isHost && !isCurrentHost && !activeSpace.id.startsWith('seed_') && (
                      <button
                        onClick={() =>
                          demoteSpeakerStudioSpace(activeSpace.id, speakerId, activeSpace.speakerIds)
                        }
                        className="mt-2 text-[10px] text-neutral-500 hover:text-rose-400 underline"
                      >
                        Demote to Listener
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Global Soundboard Widget (Shared SFX Cues for Studio Space) */}
          <div className="mb-6">
            <SoundDeckGlobalSoundboard
              spaceId={activeSpace.id}
              currentUserName={user?.displayName || 'Creator'}
            />
          </div>

          {/* Synchronized Jam Groove Controller */}
          <div className="mb-8 p-4 rounded-xl bg-[#141820] border border-[#232936] flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
                <Disc className="w-5 h-5 animate-spin-slow" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-white flex items-center gap-2">
                  Synchronized Jam Backing Groove
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300">
                    4-Bar Loop
                  </span>
                </h4>
                <p className="text-[11px] text-neutral-400">
                  {activeSpace.grooveStyle?.toUpperCase()} groove locked at {activeSpace.currentBpm} BPM
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <button
                onClick={() => {
                  if (isJamPlaying) stopJamGroove();
                  else playJamGroove(activeSpace.grooveStyle || 'afro', activeSpace.currentBpm || 120);
                }}
                className={`px-4 py-2 min-h-[40px] rounded-lg text-xs font-semibold flex items-center gap-2 transition-all ${
                  isJamPlaying
                    ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-950/40'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-950/40'
                }`}
              >
                {isJamPlaying ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" />
                    Mute Groove
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Play Backing Groove
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Listeners Gallery */}
          <div className="mb-8">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs uppercase tracking-wider text-neutral-400 font-bold flex items-center gap-2">
                <Users className="w-3.5 h-3.5 text-cyan-400" />
                Audience Floor ({activeSpace.listenersCount})
              </h3>

              {activeSpace.handRaiseIds.length > 0 && isHost && (
                <span className="text-[11px] font-semibold text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                  {activeSpace.handRaiseIds.length} requesting to speak
                </span>
              )}
            </div>

            {/* Hand-raise requests for Host */}
            {isHost && activeSpace.handRaiseIds.length > 0 && (
              <div className="p-3 mb-4 rounded-xl bg-amber-500/10 border border-amber-500/20 space-y-2">
                <p className="text-xs font-semibold text-amber-300">Requests to Speak:</p>
                <div className="flex flex-wrap gap-2">
                  {activeSpace.handRaiseIds.map((userId) => (
                    <div
                      key={userId}
                      className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#141820] border border-amber-500/30 text-xs text-white"
                    >
                      <Hand className="w-3 h-3 text-amber-400" />
                      <span>{userId === user?.uid ? 'You' : `User (${userId.slice(0, 6)})`}</span>
                      <button
                        onClick={() =>
                          promoteSpeakerStudioSpace(
                            activeSpace.id,
                            userId,
                            activeSpace.speakerIds,
                            activeSpace.handRaiseIds
                          )
                        }
                        className="text-[10px] px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                      >
                        Invite to Stage
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center gap-3 overflow-x-auto pb-2">
              {Array.from({ length: Math.min(12, activeSpace.listenersCount) }).map((_, i) => (
                <div key={i} className="flex flex-col items-center gap-1 shrink-0">
                  <div className="w-10 h-10 rounded-full bg-[#1c222e] border border-[#27303e] flex items-center justify-center text-xs font-bold text-neutral-400">
                    L{i + 1}
                  </div>
                  <span className="text-[10px] text-neutral-500 truncate max-w-[50px]">Listener</span>
                </div>
              ))}
            </div>
          </div>

          {/* Active Space Controls Bar */}
          <div className="pt-5 border-t border-[#1f242e] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {isSpeaker ? (
                <button
                  onClick={toggleMic}
                  className={`px-4 py-2.5 min-h-[44px] rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
                    isMicOn
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-950/40 ring-2 ring-emerald-400/40'
                      : 'bg-[#1c222e] hover:bg-[#252c3b] text-neutral-300 border border-[#2c3445]'
                  }`}
                >
                  {isMicOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4 text-neutral-400" />}
                  {isMicOn ? `Mic Live (${micVolume}%)` : 'Unmute Mic'}
                </button>
              ) : (
                <button
                  onClick={() => {
                    if (!user) onOpenAuth();
                    else toggleRaiseHandStudioSpace(activeSpace.id, user.uid, activeSpace.handRaiseIds);
                  }}
                  className={`px-4 py-2.5 min-h-[44px] rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
                    hasRaisedHand
                      ? 'bg-amber-600 hover:bg-amber-500 text-white shadow-lg shadow-amber-950/40'
                      : 'bg-[#1c222e] hover:bg-[#252c3b] text-neutral-300 border border-[#2c3445]'
                  }`}
                >
                  <Hand className="w-4 h-4" />
                  {hasRaisedHand ? 'Hand Raised' : 'Raise Hand to Speak'}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {isHost && !activeSpace.id.startsWith('seed_') && (
                <button
                  onClick={async () => {
                    await endStudioSpace(activeSpace.id);
                    handleLeaveSpace();
                  }}
                  className="px-4 py-2.5 min-h-[44px] rounded-xl text-xs font-semibold bg-rose-950/40 border border-rose-500/40 text-rose-300 hover:bg-rose-900/60 transition-colors"
                >
                  End Space
                </button>
              )}

              <button
                onClick={handleLeaveSpace}
                className="px-4 py-2.5 min-h-[44px] rounded-xl text-xs font-semibold bg-[#1a1f29] border border-[#2a303d] text-neutral-300 hover:text-white hover:bg-[#232833] transition-colors"
              >
                Leave Quietly
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Spaces Browser / Directory */
        <div className="space-y-6">
          {/* Hero Banner */}
          <div className="relative rounded-2xl bg-gradient-to-r from-emerald-950/40 via-[#12161f] to-purple-950/40 border border-[#242a36] p-6 sm:p-8 overflow-hidden shadow-xl">
            <div className="relative z-10 max-w-2xl space-y-3">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-semibold">
                <Radio className="w-3.5 h-3.5" />
                Audio-Only Real-Time Jam Rooms
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                Studio Spaces
              </h1>
              <p className="text-xs sm:text-sm text-neutral-400 leading-relaxed">
                Join live community-run audio spaces for real-time jamming, beat listening sessions, vocal chain feedback,
                and voice collaboration with synchronized backing grooves.
              </p>

              <div className="pt-2 flex items-center gap-3 flex-wrap">
                <button
                  onClick={() => {
                    if (!user) onOpenAuth();
                    else setIsCreatingSpace(true);
                  }}
                  className="px-5 py-2.5 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center gap-2 shadow-lg shadow-emerald-950/40 transition-all hover:scale-[1.02]"
                >
                  <Plus className="w-4 h-4" />
                  Start a Space
                </button>
              </div>
            </div>
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
            <button
              onClick={() => setCategoryFilter('all')}
              className={`px-3 py-1.5 rounded-lg transition-colors font-medium ${
                categoryFilter === 'all'
                  ? 'bg-emerald-500 text-white shadow-sm'
                  : 'bg-[#141820] text-neutral-400 hover:text-white border border-[#232833]'
              }`}
            >
              All Spaces ({spaces.length})
            </button>
            {(Object.keys(CATEGORY_LABELS) as SoundDeckSpaceCategory[]).map((cat) => (
              <button
                key={cat}
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1.5 rounded-lg transition-colors font-medium whitespace-nowrap ${
                  categoryFilter === cat
                    ? 'bg-emerald-500 text-white shadow-sm'
                    : 'bg-[#141820] text-neutral-400 hover:text-white border border-[#232833]'
                }`}
              >
                {CATEGORY_LABELS[cat].label}
              </button>
            ))}
          </div>

          {/* Active Spaces Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredSpaces.map((space) => {
              const catConfig = CATEGORY_LABELS[space.category];
              return (
                <div
                  key={space.id}
                  className="bg-[#12151c] border border-[#222733] hover:border-emerald-500/40 rounded-xl p-5 flex flex-col justify-between transition-all hover:shadow-xl hover:shadow-emerald-950/10 group"
                >
                  <div>
                    {/* Top Row */}
                    <div className="flex items-center justify-between mb-3">
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded border uppercase tracking-wider ${
                          catConfig?.color || 'bg-neutral-800 text-neutral-300'
                        }`}
                      >
                        {catConfig?.label || space.category}
                      </span>

                      <div className="flex items-center gap-1.5 text-xs text-rose-400 font-semibold">
                        <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                        LIVE
                      </div>
                    </div>

                    {/* Title & Topic */}
                    <h3 className="text-sm font-bold text-white group-hover:text-emerald-300 transition-colors line-clamp-1 mb-1">
                      {space.title}
                    </h3>
                    <p className="text-xs text-neutral-400 line-clamp-2 mb-4 leading-relaxed">
                      {space.topic}
                    </p>

                    {/* Backing Groove Badge */}
                    {space.currentBpm && (
                      <div className="mb-4 inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-md bg-[#181c25] text-amber-300 border border-[#252b38]">
                        <Music2 className="w-3 h-3 text-amber-400" />
                        {space.currentBpm} BPM • {space.grooveStyle?.toUpperCase()}
                      </div>
                    )}
                  </div>

                  <div>
                    {/* Host & Participant Count */}
                    <div className="flex items-center justify-between pt-3 border-t border-[#1e232e] mb-4 text-xs">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-full bg-[#1c222e] border border-[#27303e] flex items-center justify-center font-bold text-white text-[11px]">
                          {space.hostName[0]?.toUpperCase()}
                        </div>
                        <div className="leading-none">
                          <p className="text-white font-medium text-xs">{space.hostName}</p>
                          <p className="text-neutral-500 text-[10px]">{space.hostHandle}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 text-neutral-400 text-xs">
                        <span className="flex items-center gap-1">
                          <Mic className="w-3 h-3 text-emerald-400" />
                          {space.speakersCount}
                        </span>
                        <span className="flex items-center gap-1">
                          <Headphones className="w-3 h-3 text-cyan-400" />
                          {space.listenersCount}
                        </span>
                      </div>
                    </div>

                    {/* Join & QR Invite Actions */}
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleJoinSpace(space)}
                        className="flex-1 py-2.5 min-h-[42px] rounded-lg bg-[#191e28] hover:bg-emerald-600 text-neutral-200 hover:text-white font-semibold text-xs border border-[#2a303e] hover:border-emerald-500 flex items-center justify-center gap-2 transition-all shadow-sm"
                      >
                        <Radio className="w-3.5 h-3.5" />
                        Join Space
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                      {onShareSpaceQr && (
                        <button
                          type="button"
                          onClick={() => onShareSpaceQr(space.id)}
                          title="Share Studio Space via QR Code"
                          aria-label={`Share ${space.title} QR code`}
                          className="min-h-[42px] px-3 rounded-lg bg-[#191e28] hover:bg-[#232a38] text-amber-300 border border-[#2a303e] flex items-center justify-center transition-colors"
                        >
                          <QrCode className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Start a Space Modal */}
      {isCreatingSpace && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-lg bg-[#11141c] border border-[#232833] rounded-2xl shadow-2xl p-6 space-y-5">
            <div className="flex items-center justify-between pb-4 border-b border-[#1f242e]">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
                  <Mic className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Start a Studio Space</h3>
                  <p className="text-xs text-neutral-400">Launch a live audio room for jamming or discussion</p>
                </div>
              </div>

              <button
                onClick={() => setIsCreatingSpace(false)}
                className="p-1.5 text-neutral-400 hover:text-white rounded-lg hover:bg-[#202530]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSpace} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-neutral-300 mb-1">Space Title *</label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Late Night Afrobeat Pocket & Vocal Session"
                  className="w-full px-3 py-2 bg-[#0c0e14] border border-[#232833] rounded-lg text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-emerald-500/50"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-300 mb-1">
                  Discussion Goal / Jam Topic
                </label>
                <textarea
                  rows={2}
                  maxLength={240}
                  value={newTopic}
                  onChange={(e) => setNewTopic(e.target.value)}
                  placeholder="What is this space about? Who should jump on mic?"
                  className="w-full px-3 py-2 bg-[#0c0e14] border border-[#232833] rounded-lg text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-emerald-500/50 resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-300 mb-1">Category</label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as SoundDeckSpaceCategory)}
                  className="w-full px-3 py-2 bg-[#0c0e14] border border-[#232833] rounded-lg text-xs text-white focus:outline-none focus:border-emerald-500/50"
                >
                  <option value="jam">Live Jam Session</option>
                  <option value="production">DAW & Beat Production</option>
                  <option value="listening">Listening Party & Track Feedback</option>
                  <option value="dj">DJ Set & Mixing</option>
                  <option value="talk">Studio Talk & Creator Networking</option>
                  <option value="collab">Co-Writing & Vocal Collab</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3 p-3 bg-[#161a22] rounded-xl border border-[#252b38]">
                <div>
                  <label className="block text-[11px] font-semibold text-amber-300 mb-1">Backing Style</label>
                  <select
                    value={newStyle}
                    onChange={(e) => setNewStyle(e.target.value as GlobalGrooveStyle)}
                    className="w-full px-2.5 py-1.5 bg-[#0c0e14] border border-[#232833] rounded-lg text-xs text-white focus:outline-none"
                  >
                    <option value="afro">Afrobeat (112 BPM)</option>
                    <option value="amapiano">Amapiano (114 BPM)</option>
                    <option value="house">Deep House (124 BPM)</option>
                    <option value="garage">UK Garage (130 BPM)</option>
                    <option value="trap">Trap (140 BPM)</option>
                    <option value="lofi">Lofi Chill (85 BPM)</option>
                    <option value="benga">Benga (120 BPM)</option>
                    <option value="gengetone">Gengetone (100 BPM)</option>
                  </select>
                </div>

                <div>
                  <div className="flex justify-between text-[11px] font-semibold text-amber-300 mb-1">
                    <span>Tempo</span>
                    <span>{newBpm} BPM</span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={160}
                    value={newBpm}
                    onChange={(e) => setNewBpm(Number(e.target.value))}
                    className="w-full accent-amber-500 cursor-pointer"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-[#1f242e] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreatingSpace(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-[#2a303d] text-neutral-300 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !newTitle.trim()}
                  className="px-5 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-2 shadow-lg shadow-emerald-950/40 disabled:opacity-50"
                >
                  <Radio className="w-3.5 h-3.5" />
                  {isSubmitting ? 'Starting...' : 'Go Live with Space'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
