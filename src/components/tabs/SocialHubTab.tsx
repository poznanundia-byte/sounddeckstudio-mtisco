import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { type User } from 'firebase/auth';
import {
  Search,
  Home,
  CircleDot,
  PlaySquare,
  MessageSquareText,
  Users,
  LayoutGrid,
  MessagesSquare,
  UserPlus,
  UserCheck,
  LogIn,
  LogOut,
  Image as ImageIcon,
  Video,
  Music2,
  Send,
  X,
  Radio,
  ListMusic,
  CupSoda,
  Mail,
  Pin,
  Trash2,
  Mic,
  QrCode,
  Scissors,
  Bell,
  Film,
  Plus,
  AtSign,
  Heart,
  MessageCircle,
  Sparkles,
  Phone,
} from 'lucide-react';
import {
  signInWithGooglePopup,
  signInWithGoogleRedirectFallback,
  logoutUser,
  recordUserAuthEvent,
  type CreatorPrivateInfo,
  type CreatorProfile,
  type SavedMusicProject,
  type SavedSocialCampaign,
} from '../../firebase';
import {
  createSoundDeckPost,
  updateSoundDeckPostMetrics,
  deleteSoundDeckPost,
  subscribeSoundDeckPosts,
  createSoundDeckStory,
  deleteSoundDeckStory,
  subscribeSoundDeckStories,
  connectSoundDeckUser,
  disconnectSoundDeckUser,
  subscribeSoundDeckConnections,
  sendSoundDeckMessage,
  deleteSoundDeckMessage,
  subscribePublicChannelMessages,
  subscribeMyDmMessages,
  createSoundDeckPlaylist,
  addTrackToSocialPlaylist,
  subscribeSoundDeckPlaylists,
  togglePinSoundDeckPost,
  toggleSocialPostEmojiReaction,
  recordSocialPostView,
  getLocalRemovedPostIds,
  saveLocalRemovedPostIds,
  restoreSoundDeckPostLocally,
  createSoundDeckNotification,
  subscribeMySocialNotifications,
  markSocialNotificationRead,
  markAllSocialNotificationsRead,
  type SoundDeckPostFormat,
  type SoundDeckMediaType,
  type SoundDeckSocialPost,
  type SoundDeckSocialStory,
  type SoundDeckSocialConnection,
  type SoundDeckSocialMessage,
  type SoundDeckStoryBgTheme,
  type SoundDeckPlaylist,
  type SoundDeckStudioSpace,
  type SoundDeckSocialNotification,
} from '../../services/sounddeckSocial';
import {
  SOCIAL_VIDEO_CATEGORIES,
  YOUTH_GLOBAL_CHALLENGES,
  extractVideoDurationAndPoster,
  uploadSocialMediaFile,
  parseExternalVideoEmbed,
  parseClockToSeconds,
  serializeVideoMeta,
  saveSocialComposerDraft,
  loadSocialComposerDraft,
  clearSocialComposerDraft,
  formatDurationClock,
} from '../../services/videoStudio';
import type { IncomingSharePayload } from '../social/GoogleSocialBridgePanel';
import {
  SOCIAL_SECTIONS,
  SOCIAL_FORMAT_OPTIONS,
  COMMUNITY_CHAT_ROOMS,
  SEED_SOCIAL_POSTS,
  SEED_CHANNEL_MESSAGES,
  readSeenStoryIdsMap,
  writeSeenStoryIdsMap,
  type SocialSectionId,
} from '../social/SoundDeckSocialTypes';
import { SoundDeckStoryBar } from '../social/SoundDeckStoryViewer';
import { SoundDeckFeedCard } from '../social/SoundDeckFeedCard';
import { SoundDeckMessagesView, buildDmRoomId } from '../social/SoundDeckMessagesView';
import { SoundDeckShareModal } from '../social/SoundDeckShareModal';
import { SoundDeckLiveReelsTheater } from '../social/SoundDeckLiveReelsTheater';
import { SoundDeckLiveBroadcastView } from '../social/SoundDeckLiveBroadcastView';
import { SoundDeckTrendingSidebar } from '../social/SoundDeckTrendingSidebar';
import { SoundDeckStudioSpaces } from '../social/SoundDeckStudioSpaces';
import { SoundDeckPostRemoverModal } from '../social/SoundDeckPostRemoverModal';
import { SoundDeckQrShareModal } from '../social/SoundDeckQrShareModal';
import { SoundDeckCapCutEditorModal } from '../social/SoundDeckCapCutEditorModal';
import { SoundDeckEmojiPicker } from '../social/SoundDeckEmojiPicker';
import { SoundDeckVideoRecorderModal, type RecorderMode } from '../social/SoundDeckVideoRecorderModal';
import { SoundDeckDuetModal } from '../social/SoundDeckDuetModal';
import { SoundDeckMiniPlayerDock } from '../social/SoundDeckMiniPlayerDock';
import { SoundDeckNotificationsView } from '../social/SoundDeckNotificationsView';
import { SoundDeckCreatorBoostModal } from '../social/SoundDeckCreatorBoostModal';
import {
  SoundDeckCollaborativePlaylist,
  PLAYLIST_GENRE_STYLES,
} from '../social/SoundDeckCollaborativePlaylist';
import { useWebRtcLiveStream } from '../../hooks/useWebRtcLiveStream';

interface SocialHubTabProps {
  user: User | null;
  profile?: CreatorProfile | null;
  privateInfo: CreatorPrivateInfo | null;
  campaigns: SavedSocialCampaign[];
  projects?: SavedMusicProject[];
  creators?: CreatorProfile[];
  activeTrackTitle: string;
  studioBpm?: number;
  externalLiveStories?: SoundDeckSocialStory[];
  seenStoryIds?: Record<string, boolean>;
  onMarkStorySeen?: (storyId: string) => void;
  storyOpenRequest?: { mode: 'unseen' | 'composer'; nonce: number } | null;
  onOpenAuth: () => void;
  onPrivateInfoSaved: () => void;
  onSupportCreator?: (recipient?: string) => void;
  highlightedCampaignId?: string | null;
  incomingSharePayload?: IncomingSharePayload | null;
  onClearIncomingShare?: () => void;
  initialSpaceId?: string | null;
  initialProfileQuery?: string | null;
  onStartCall?: (
    target: { uid: string; name: string; handle?: string; avatar?: string },
    callType: 'audio' | 'video'
  ) => void;
}

const SECTION_ICONS: Record<SocialSectionId, typeof Home> = {
  feed: Home,
  notifications: Bell,
  stories: CircleDot,
  spaces: Mic,
  live: Radio,
  videos: PlaySquare,
  playlists: ListMusic,
  threads: MessageSquareText,
  communities: Users,
  boards: LayoutGrid,
  messages: MessagesSquare,
  people: UserPlus,
};

async function compressFeedImageToDataUrl(file: File, maxDim = 1080): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || '').slice(0, 440000));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error('Could not decode image.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

function toHandle(name: string): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 24);
  return `@${clean || 'creator'}`;
}

function readInteractionMap(storageKey: string): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, boolean>;
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

function writeInteractionMap(storageKey: string, next: Record<string, boolean>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

export function SocialHubTab({
  user,
  profile,
  projects = [],
  creators = [],
  activeTrackTitle,
  studioBpm = 112,
  externalLiveStories,
  seenStoryIds: externalSeenStoryIds,
  onMarkStorySeen: externalOnMarkStorySeen,
  storyOpenRequest: externalStoryOpenRequest,
  onOpenAuth,
  onSupportCreator,
  incomingSharePayload,
  onClearIncomingShare,
  initialSpaceId = null,
  initialProfileQuery = null,
  onStartCall,
}: SocialHubTabProps) {
  const [activeSection, setActiveSection] = useState<SocialSectionId>(() =>
    initialSpaceId ? 'spaces' : initialProfileQuery ? 'people' : 'feed'
  );
  const [feedFilter, setFeedFilter] = useState<'all' | 'my_profile' | 'following' | 'saved' | 'photos' | 'blogs'>('all');
  const [searchQuery, setSearchQuery] = useState(() => initialProfileQuery || '');
  const [selectedHashtag, setSelectedHashtag] = useState<string | null>(null);
  const [highlightedPostId, setHighlightedPostId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      return new URLSearchParams(window.location.search).get('post');
    } catch {
      return null;
    }
  });
  const [sharingPost, setSharingPost] = useState<SoundDeckSocialPost | null>(null);
  const [boostPostTarget, setBoostPostTarget] = useState<SoundDeckSocialPost | null>(null);
  const [pollOptionInputs, setPollOptionInputs] = useState<string[]>(['', '']);

  // Interactive Remover, QR Share, CapCut Editor, Emoji Reactions, Studio Spaces State
  const [removedPostIds, setRemovedPostIds] = useState<Set<string>>(() => getLocalRemovedPostIds());
  const [seedEmojiReactions, setSeedEmojiReactions] = useState<
    Record<string, Record<string, string[]>>
  >({});
  const [removerModalOpen, setRemoverModalOpen] = useState(false);
  const [qrShareState, setQrShareState] = useState<{
    isOpen: boolean;
    mode: 'profile' | 'space';
    spaceId?: string | null;
  }>({ isOpen: false, mode: 'profile', spaceId: null });
  const [capCutEditorOpen, setCapCutEditorOpen] = useState(false);
  const [composerEditMetaJson, setComposerEditMetaJson] = useState<string>('');
  const [studioSpacesList, setStudioSpacesList] = useState<SoundDeckStudioSpace[]>([]);
  const [videosInitialMode, setVideosInitialMode] = useState<'foryou' | 'reels'>('foryou');
  const [notifPopoverOpen, setNotifPopoverOpen] = useState(false);
  const [notifPopoverFilter, setNotifPopoverFilter] = useState<
    'all' | 'follows' | 'comments' | 'mentions' | 'likes'
  >('all');
  const notifPopoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!notifPopoverOpen) return;
    const handleDocClick = (e: MouseEvent) => {
      if (notifPopoverRef.current && !notifPopoverRef.current.contains(e.target as Node)) {
        setNotifPopoverOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotifPopoverOpen(false);
    };
    document.addEventListener('mousedown', handleDocClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleDocClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [notifPopoverOpen]);

  useEffect(() => {
    if (initialSpaceId) {
      setActiveSection('spaces');
    } else if (initialProfileQuery) {
      setSearchQuery(initialProfileQuery);
      setActiveSection('people');
    }
  }, [initialSpaceId, initialProfileQuery]);

  // Synced Firestore Social State
  const [livePosts, setLivePosts] = useState<SoundDeckSocialPost[]>([]);
  const [localLiveStories, setLocalLiveStories] = useState<SoundDeckSocialStory[]>([]);
  const [connections, setConnections] = useState<SoundDeckSocialConnection[]>([]);
  const [channelMessages, setChannelMessages] = useState<SoundDeckSocialMessage[]>([]);
  const [dmMessages, setDmMessages] = useState<SoundDeckSocialMessage[]>([]);
  const [livePlaylists, setLivePlaylists] = useState<SoundDeckPlaylist[]>([]);
  const [liveNotifications, setLiveNotifications] = useState<SoundDeckSocialNotification[]>([]);

  // Persistent per-user engagement memory (likes, reposts, bookmarks, seen stories, read notifications)
  const interactionScope = user?.uid || 'guest';
  const [likedIds, setLikedIds] = useState<Record<string, boolean>>(() =>
    readInteractionMap(`sounddeck_social_liked_${interactionScope}`)
  );
  const [repostedIds, setRepostedIds] = useState<Record<string, boolean>>(() =>
    readInteractionMap(`sounddeck_social_reposted_${interactionScope}`)
  );
  const [bookmarkedIds, setBookmarkedIds] = useState<Record<string, boolean>>(() =>
    readInteractionMap(`sounddeck_social_saved_${interactionScope}`)
  );
  const [localSeenStoryIds, setLocalSeenStoryIds] = useState<Record<string, boolean>>(() =>
    readSeenStoryIdsMap(user?.uid)
  );
  const [localReadNotifIds, setLocalReadNotifIds] = useState<Record<string, boolean>>(() =>
    readInteractionMap(`sounddeck_social_notifs_read_${interactionScope}`)
  );

  useEffect(() => {
    setLikedIds(readInteractionMap(`sounddeck_social_liked_${interactionScope}`));
    setRepostedIds(readInteractionMap(`sounddeck_social_reposted_${interactionScope}`));
    setBookmarkedIds(readInteractionMap(`sounddeck_social_saved_${interactionScope}`));
    setLocalSeenStoryIds(readSeenStoryIdsMap(user?.uid));
    setLocalReadNotifIds(readInteractionMap(`sounddeck_social_notifs_read_${interactionScope}`));
  }, [interactionScope, user?.uid]);

  const effectiveLiveStories = externalLiveStories ?? localLiveStories;
  const effectiveSeenStoryIds = externalSeenStoryIds ?? localSeenStoryIds;
  const effectiveStoryOpenRequest = externalStoryOpenRequest || null;

  const handleMarkStorySeen = (storyId: string) => {
    if (externalOnMarkStorySeen) {
      externalOnMarkStorySeen(storyId);
      return;
    }
    setLocalSeenStoryIds((prev) => {
      if (prev[storyId]) return prev;
      const next = { ...prev, [storyId]: true };
      writeSeenStoryIdsMap(user?.uid, next);
      return next;
    });
  };

  // Messaging navigation state
  const [selectedRoomId, setSelectedRoomId] = useState<string>('room_general_lounge');
  const [selectedDmTarget, setSelectedDmTarget] = useState<{ uid: string; name: string } | null>(null);

  // Composer state
  const [postFormat, setPostFormat] = useState<SoundDeckPostFormat>('post');
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [postTagsInput, setPostTagsInput] = useState('');
  const [mediaType, setMediaType] = useState<SoundDeckMediaType>('none');
  const [mediaUrl, setMediaUrl] = useState('');
  const [attachedTrackTitle, setAttachedTrackTitle] = useState('');
  const [attachedBpm, setAttachedBpm] = useState<number | undefined>(undefined);
  const [attachPlaylistOpen, setAttachPlaylistOpen] = useState(false);
  const [composerPlaylistTitle, setComposerPlaylistTitle] = useState('');
  const [composerSeedTrackTitle, setComposerSeedTrackTitle] = useState('');
  const [composerSeedStyleIdx, setComposerSeedStyleIdx] = useState(0);
  const [composerSeedBpm, setComposerSeedBpm] = useState(112);
  const [publishing, setPublishing] = useState(false);

  // Global Long-Form Video, Recorder, Duet & Mini-Player Dock State
  const [pendingVideoFile, setPendingVideoFile] = useState<File | Blob | null>(null);
  const [mediaPosterUrl, setMediaPosterUrl] = useState('');
  const [videoDurationSec, setVideoDurationSec] = useState<number | undefined>(undefined);
  const [videoCategory, setVideoCategory] = useState<string>('Music & Beats');
  const [videoChaptersText, setVideoChaptersText] = useState('');
  const [externalLinkOpen, setExternalLinkOpen] = useState(false);
  const [externalVideoLinkInput, setExternalVideoLinkInput] = useState('');
  const [videoUploadPct, setVideoUploadPct] = useState<number | null>(null);
  const [selectedChallengeTag, setSelectedChallengeTag] = useState('');
  const [recorderModal, setRecorderModal] = useState<{ isOpen: boolean; mode: RecorderMode }>({
    isOpen: false,
    mode: 'long_16_9',
  });
  const [duetTargetPost, setDuetTargetPost] = useState<SoundDeckSocialPost | null>(null);
  const [miniPlayerPost, setMiniPlayerPost] = useState<SoundDeckSocialPost | null>(null);
  const [cinemaTargetPostId, setCinemaTargetPostId] = useState<string | null>(null);
  const [savedDraftPrompt, setSavedDraftPrompt] = useState<ReturnType<typeof loadSocialComposerDraft>>(null);

  // Standalone Collaborative Playlist builder state
  const [newPlaylistTitle, setNewPlaylistTitle] = useState('');
  const [newPlaylistDesc, setNewPlaylistDesc] = useState('');
  const [newPlaylistTrackTitle, setNewPlaylistTrackTitle] = useState('');
  const [newPlaylistStyleIdx, setNewPlaylistStyleIdx] = useState(0);
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);

  // Auth & feedback state
  const [authBusy, setAuthBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  const currentUserName =
    profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'SoundDeck Creator';
  const currentUserAvatar = profile?.avatarUrl || user?.photoURL || undefined;
  const currentUserHandle = toHandle(currentUserName);

  const webRtcLive = useWebRtcLiveStream({
    userId: user?.uid,
    displayName: currentUserName,
    handle: currentUserHandle,
    avatarUrl: currentUserAvatar,
  });

  const hasExternalStories = Boolean(externalLiveStories);

  // Subscribe to real-time SoundDeck Social collections when signed in
  useEffect(() => {
    if (!user?.uid) {
      setLivePosts([]);
      setLocalLiveStories([]);
      setConnections([]);
      setChannelMessages([]);
      setDmMessages([]);
      setLivePlaylists([]);
      setLiveNotifications([]);
      return;
    }

    const unsubPosts = subscribeSoundDeckPosts(setLivePosts);
    const unsubStories = hasExternalStories ? () => {} : subscribeSoundDeckStories(setLocalLiveStories);
    const unsubConn = subscribeSoundDeckConnections(setConnections);
    const unsubChannels = subscribePublicChannelMessages(setChannelMessages);
    const unsubDms = subscribeMyDmMessages(user.uid, setDmMessages);
    const unsubPlaylists = subscribeSoundDeckPlaylists(setLivePlaylists);
    const unsubNotifs = subscribeMySocialNotifications(user.uid, setLiveNotifications);

    return () => {
      unsubPosts();
      unsubStories();
      unsubConn();
      unsubChannels();
      unsubDms();
      unsubPlaylists();
      unsubNotifs();
    };
  }, [user?.uid, hasExternalStories]);

  // Accept incoming share payload from DiscoverTab or URL Share Target
  useEffect(() => {
    if (!incomingSharePayload) return;
    setActiveSection('feed');
    setPostFormat('post');
    if (incomingSharePayload.title) {
      setPostTitle(incomingSharePayload.title.slice(0, 140));
    }
    const bodyParts = [incomingSharePayload.text, incomingSharePayload.url].filter(Boolean);
    if (bodyParts.length > 0) {
      setPostBody(bodyParts.join('\n\n').slice(0, 2800));
    }
    if (incomingSharePayload.trackTitle || incomingSharePayload.title) {
      setAttachedTrackTitle(
        (incomingSharePayload.trackTitle || incomingSharePayload.title || '').slice(0, 120)
      );
      setAttachedBpm(studioBpm);
      setMediaType('audio');
    }
    setNotice({
      type: 'ok',
      text: 'Shared draft loaded into SoundDeck Social composer. Ready to publish.',
    });
    onClearIncomingShare?.();
  }, [incomingSharePayload, onClearIncomingShare, studioBpm]);

  // Check for saved draft on sign-in scope change
  useEffect(() => {
    const existing = loadSocialComposerDraft(user?.uid);
    if (existing && (existing.postBody.trim() || existing.postTitle.trim())) {
      setSavedDraftPrompt(existing);
    } else {
      setSavedDraftPrompt(null);
    }
  }, [user?.uid]);

  // Auto-save composer draft quietly while typing
  useEffect(() => {
    if (!postBody.trim() && !postTitle.trim()) return;
    const timer = window.setTimeout(() => {
      saveSocialComposerDraft(user?.uid, {
        postFormat,
        postTitle,
        postBody,
        postTagsInput,
        videoCategory,
        chaptersText: videoChaptersText,
        challengeTag: selectedChallengeTag || undefined,
        savedAtMs: Date.now(),
      });
    }, 500);
    return () => window.clearTimeout(timer);
  }, [
    user?.uid,
    postFormat,
    postTitle,
    postBody,
    postTagsInput,
    videoCategory,
    videoChaptersText,
    selectedChallengeTag,
  ]);

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  };

  // Synced Google Sign-In & Sign-Out handlers
  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    setNotice(null);
    try {
      const signedInUser = await signInWithGooglePopup();
      await recordUserAuthEvent(signedInUser, {
        forceIncrement: true,
        eventKind: 'login',
      });
      showNotice('ok', `Signed in as ${signedInUser.displayName || signedInUser.email}.`);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-blocked' || code === 'auth/cancelled-popup-request') {
        try {
          await signInWithGoogleRedirectFallback();
          return;
        } catch {
          // fall through
        }
      }
      showNotice(
        'err',
        err instanceof Error ? err.message : 'Google sign-in could not complete. Try the Sign In modal.'
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await logoutUser();
      showNotice('ok', 'Signed out across SoundDeck Studio and SoundDeck Social.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Sign-out failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  // Combined live + starter feed (live Firestore posts appear first, removed items filtered)
  const allPosts = useMemo(() => {
    return [...livePosts, ...SEED_SOCIAL_POSTS]
      .filter((p) => !removedPostIds.has(p.id))
      .map((p) => {
        if (p.id.startsWith('seed_') && seedEmojiReactions[p.id]) {
          return { ...p, emojiReactions: seedEmojiReactions[p.id] };
        }
        return p;
      });
  }, [livePosts, removedPostIds, seedEmojiReactions]);

  const allStories = useMemo(() => {
    const now = Date.now();
    return effectiveLiveStories.filter((s) => s.expiresAtMs > now);
  }, [effectiveLiveStories]);

  const unseenStatusesCount = useMemo(() => {
    return allStories.filter(
      (s) => (!user?.uid || s.authorId !== user.uid) && !effectiveSeenStoryIds[s.id]
    ).length;
  }, [allStories, user?.uid, effectiveSeenStoryIds]);

  const allChannelMessages = useMemo(() => {
    return channelMessages.length > 0 ? channelMessages : SEED_CHANNEL_MESSAGES;
  }, [channelMessages]);

  const myFollowingSet = useMemo(() => {
    const set = new Set<string>();
    if (!user?.uid) return set;
    connections.forEach((c) => {
      if (c.followerId === user.uid) set.add(c.targetId);
    });
    return set;
  }, [connections, user?.uid]);

  const myFollowersCount = useMemo(() => {
    if (!user?.uid) return 0;
    return connections.filter((c) => c.targetId === user.uid).length;
  }, [connections, user?.uid]);

  const mergedNotifications = useMemo<SoundDeckSocialNotification[]>(() => {
    const recipient = user?.uid || 'guest';
    const items: SoundDeckSocialNotification[] = liveNotifications.map((n) => ({
      ...n,
      isRead: n.isRead || Boolean(localReadNotifIds[n.id]),
    }));

    const existingFollowActorIds = new Set(
      liveNotifications.filter((n) => n.notifType === 'follow').map((n) => n.actorId)
    );

    if (user?.uid) {
      connections.forEach((c) => {
        if (c.targetId === user.uid && !existingFollowActorIds.has(c.followerId)) {
          const derivedId = `conn_${c.id}`;
          items.push({
            id: derivedId,
            recipientId: user.uid,
            actorId: c.followerId,
            actorName: c.followerName,
            actorHandle: toHandle(c.followerName),
            notifType: 'follow',
            isRead: Boolean(localReadNotifIds[derivedId]),
            createdAtMs: c.createdAtMs,
          });
        }
      });
    }

    if (items.length === 0) {
      const now = Date.now();
      const starters: SoundDeckSocialNotification[] = [
        {
          id: 'seed_notif_today_follow',
          recipientId: recipient,
          actorId: 'seed_creator_amara',
          actorName: 'Amara Beats',
          actorHandle: '@amarabeats',
          notifType: 'follow',
          isRead: Boolean(localReadNotifIds['seed_notif_today_follow']),
          createdAtMs: now - 35 * 60 * 1000,
        },
        {
          id: 'seed_notif_today_comment',
          recipientId: recipient,
          actorId: 'seed_creator_kofi',
          actorName: 'Kofi Synth',
          actorHandle: '@kofisynth',
          notifType: 'comment',
          postId: 'seed_long_youth_doc',
          postTitle: 'Global Youth Documentary Session',
          previewText: 'That vocal chain pocket at 112 BPM sounds super crisp! 🔥🎧',
          isRead: Boolean(localReadNotifIds['seed_notif_today_comment']),
          createdAtMs: now - 3 * 60 * 60 * 1000,
        },
        {
          id: 'seed_notif_week_reaction',
          recipientId: recipient,
          actorId: 'seed_creator_zuri',
          actorName: 'DJ Zuri',
          actorHandle: '@djzuri',
          notifType: 'reaction',
          emoji: '🚀',
          postId: 'seed_long_masterclass',
          postTitle: 'Full-Stack Creative App + Sound Engine',
          isRead: Boolean(localReadNotifIds['seed_notif_week_reaction']),
          createdAtMs: now - 3 * 24 * 60 * 60 * 1000,
        },
        {
          id: 'seed_notif_week_follow',
          recipientId: recipient,
          actorId: 'seed_creator_elena',
          actorName: 'Elena Rostova',
          actorHandle: '@elenatech',
          notifType: 'follow',
          isRead: Boolean(localReadNotifIds['seed_notif_week_follow']),
          createdAtMs: now - 5 * 24 * 60 * 60 * 1000,
        },
        {
          id: 'seed_notif_today_mention',
          recipientId: recipient,
          actorId: 'seed_creator_zuri',
          actorName: 'DJ Zuri',
          actorHandle: '@djzuri',
          notifType: 'mention',
          postId: 'seed_reel_afro_remix',
          postTitle: 'Studio Chop Session #04',
          previewText: 'Tagged you @creator — hop on this 112 BPM bounce for a split-screen duet! 🎬🔥',
          isRead: Boolean(localReadNotifIds['seed_notif_today_mention']),
          createdAtMs: now - 55 * 60 * 1000,
        },
        {
          id: 'seed_notif_month_like',
          recipientId: recipient,
          actorId: 'seed_creator_amara',
          actorName: 'Amara Beats',
          actorHandle: '@amarabeats',
          notifType: 'like',
          postId: 'seed_long_youth_doc',
          postTitle: 'Youth Creators Building Without Gatekeepers',
          isRead: Boolean(localReadNotifIds['seed_notif_month_like']),
          createdAtMs: now - 16 * 24 * 60 * 60 * 1000,
        },
      ];
      items.push(...starters);
    }

    return items.sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [liveNotifications, connections, user?.uid, localReadNotifIds]);

  const unreadNotificationsCount = useMemo(
    () => mergedNotifications.filter((n) => !n.isRead).length,
    [mergedNotifications]
  );

  const handleMarkNotificationRead = (notificationId: string) => {
    setLocalReadNotifIds((prev) => {
      if (prev[notificationId]) return prev;
      const next = { ...prev, [notificationId]: true };
      writeInteractionMap(`sounddeck_social_notifs_read_${interactionScope}`, next);
      return next;
    });
    if (user?.uid) {
      void markSocialNotificationRead(notificationId).catch(() => {});
    }
  };

  const handleMarkAllNotificationsRead = () => {
    const next = { ...localReadNotifIds };
    mergedNotifications.forEach((n) => {
      next[n.id] = true;
    });
    setLocalReadNotifIds(next);
    writeInteractionMap(`sounddeck_social_notifs_read_${interactionScope}`, next);
    if (user?.uid) {
      void markAllSocialNotificationsRead(liveNotifications).catch(() => {});
    }
    showNotice('ok', 'All notifications marked as read.');
  };

  const myPostsCount = useMemo(() => {
    if (!user?.uid) return 0;
    return allPosts.filter((p) => p.authorId === user.uid).length;
  }, [allPosts, user?.uid]);

  const myPinnedPostsCount = useMemo(() => {
    if (!user?.uid) return 0;
    return allPosts.filter((p) => p.authorId === user.uid && p.isPinned).length;
  }, [allPosts, user?.uid]);

  // Trending hashtags computed from live + showcase posts
  const trendingTags = useMemo(() => {
    const counts = new Map<string, number>();
    allPosts.forEach((p) => {
      p.hashtags.forEach((tag) => {
        const clean = tag.toLowerCase();
        counts.set(clean, (counts.get(clean) || 0) + 1);
      });
    });
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
  }, [allPosts]);

  // People directory combining Firestore creators + feed authors
  const peopleDirectory = useMemo(() => {
    const map = new Map<
      string,
      {
        uid: string;
        displayName: string;
        handle: string;
        role: string;
        bio?: string;
        avatarUrl?: string;
        location?: string;
      }
    >();

    creators.forEach((c) => {
      if (c.uid === user?.uid) return;
      map.set(c.uid, {
        uid: c.uid,
        displayName: c.displayName,
        handle: toHandle(c.displayName),
        role: c.role,
        bio: c.bio,
        avatarUrl: c.avatarUrl,
        location: c.location,
      });
    });

    allPosts.forEach((p) => {
      if (p.authorId === user?.uid || map.has(p.authorId)) return;
      map.set(p.authorId, {
        uid: p.authorId,
        displayName: p.authorName,
        handle: p.authorHandle,
        role: p.authorRole,
        avatarUrl: p.authorAvatar,
      });
    });

    return Array.from(map.values());
  }, [creators, allPosts, user?.uid]);

  // Extract @mentions from posts or comments and dispatch Firebase mention notifications
  const dispatchMentionNotifications = (
    text: string,
    postId?: string,
    postTitle?: string
  ) => {
    if (!user?.uid || !text) return;
    const matches = text.match(/@([a-zA-Z0-9_]{2,32})/g);
    if (!matches || matches.length === 0) return;

    const mentionedTokens = Array.from(
      new Set(matches.map((m) => m.slice(1).toLowerCase()))
    ).slice(0, 6);

    const notifiedRecipients = new Set<string>();
    mentionedTokens.forEach((token) => {
      const target = peopleDirectory.find((person) => {
        const cleanHandle = person.handle.replace(/^@/, '').toLowerCase();
        const cleanName = person.displayName.toLowerCase().replace(/[^a-z0-9_]/g, '');
        return cleanHandle === token || cleanName === token;
      });
      if (
        target &&
        target.uid !== user.uid &&
        !target.uid.startsWith('seed_') &&
        !notifiedRecipients.has(target.uid)
      ) {
        notifiedRecipients.add(target.uid);
        void createSoundDeckNotification({
          recipientId: target.uid,
          actorId: user.uid,
          actorName: currentUserName,
          actorHandle: currentUserHandle,
          actorAvatar: currentUserAvatar,
          notifType: 'mention',
          postId,
          postTitle,
          previewText: text.slice(0, 200),
        });
      }
    });
  };

  // Post Composer Media Handlers
  const handlePickImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressFeedImageToDataUrl(file);
      if (dataUrl.length > 440000) {
        showNotice('err', 'Image exceeds size limit after compression. Please pick a smaller image.');
        return;
      }
      setMediaType('image');
      setMediaUrl(dataUrl);
      if (postFormat === 'post') setPostFormat('photo');
    } catch {
      showNotice('err', 'Could not load image file.');
    }
    e.target.value = '';
  };

  const handlePickVideo = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    setPendingVideoFile(file);
    setMediaType('video');
    setMediaUrl(objectUrl);
    setExternalVideoLinkInput('');
    setExternalLinkOpen(false);
    e.target.value = '';

    const probe = await extractVideoDurationAndPoster(file);
    if (probe.durationSec) {
      setVideoDurationSec(probe.durationSec);
      if (probe.durationSec >= 90) {
        setPostFormat('video');
      } else if (postFormat !== 'video' && postFormat !== 'livestream') {
        setPostFormat('reel');
      }
    } else if (postFormat !== 'reel' && postFormat !== 'livestream') {
      setPostFormat('video');
    }
    if (probe.posterDataUrl) {
      setMediaPosterUrl(probe.posterDataUrl);
    }
  };

  const handleAttachActiveStudioTrack = () => {
    setMediaType('audio');
    setMediaUrl('');
    setPendingVideoFile(null);
    setAttachedTrackTitle(activeTrackTitle || 'Untitled Studio Session');
    setAttachedBpm(studioBpm || 112);
    if (!postTitle.trim()) {
      setPostTitle(`${activeTrackTitle || 'Studio Preview'} (${studioBpm || 112} BPM)`);
    }
  };

  const handlePublishPost = async () => {
    if (!user?.uid) {
      onOpenAuth();
      return;
    }
    const cleanBody = postBody.trim();
    if (!cleanBody) {
      showNotice('err', 'Write something to share before publishing.');
      return;
    }

    const formatMeta =
      SOCIAL_FORMAT_OPTIONS.find((f) => f.id === postFormat) || SOCIAL_FORMAT_OPTIONS[0];
    const parsedTags = postTagsInput
      .split(/[\s,]+/)
      .map((t) => t.replace(/^#+/, '').trim())
      .filter(Boolean)
      .slice(0, 8);
    if (selectedChallengeTag && !parsedTags.includes(selectedChallengeTag)) {
      parsedTags.unshift(selectedChallengeTag);
    }

    const includeCollabPlaylist = postFormat === 'playlist' || attachPlaylistOpen;

    setPublishing(true);
    try {
      let createdPlaylistId: string | undefined;
      let createdPlaylistTitle: string | undefined;

      if (includeCollabPlaylist) {
        const resolvedTitle =
          composerPlaylistTitle.trim() ||
          postTitle.trim() ||
          `${currentUserName}'s Collaborative Queue`;
        createdPlaylistTitle = resolvedTitle.slice(0, 120);
        createdPlaylistId = await createSoundDeckPlaylist({
          creatorId: user.uid,
          creatorName: currentUserName,
          title: createdPlaylistTitle,
          description: cleanBody.slice(0, 260),
          contextType: 'post',
        });

        const seedTrackName = composerSeedTrackTitle.trim() || attachedTrackTitle.trim();
        if (seedTrackName) {
          const styleInfo =
            PLAYLIST_GENRE_STYLES[composerSeedStyleIdx] || PLAYLIST_GENRE_STYLES[0];
          await addTrackToSocialPlaylist(createdPlaylistId, {
            title: seedTrackName,
            artistName: currentUserName,
            genre: styleInfo.genre,
            style: styleInfo.style,
            bpm: composerSeedBpm || attachedBpm || styleInfo.defaultBpm,
            addedById: user.uid,
            addedByName: currentUserName,
            currentTracksCount: 0,
          });
        }
      }

      // Resolve persistent video URL (either streaming upload to /api/social/media/upload OR external YouTube/Vimeo embed)
      let resolvedMediaUrl: string | undefined = mediaUrl || undefined;
      let resolvedPosterUrl: string | undefined = mediaPosterUrl || undefined;
      let resolvedVideoMetaJson: string | undefined;

      const parsedChapters = videoChaptersText
        .split('\n')
        .map((line) => {
          const m = line.trim().match(/^(\d{1,2}:\d{2}(?::\d{2})?)\s+(.+)$/);
          if (!m) return null;
          const sec = parseClockToSeconds(m[1]);
          if (sec === null) return null;
          return { timeSec: sec, label: m[2].trim().slice(0, 64) };
        })
        .filter((c): c is { timeSec: number; label: string } => Boolean(c));

      if (externalVideoLinkInput.trim()) {
        const parsedEmbed = parseExternalVideoEmbed(externalVideoLinkInput);
        if (!parsedEmbed) {
          showNotice('err', 'Please check your YouTube, Vimeo, or video link URL.');
          setPublishing(false);
          return;
        }
        resolvedMediaUrl = parsedEmbed.watchUrl;
        if (!resolvedPosterUrl && parsedEmbed.posterUrl) {
          resolvedPosterUrl = parsedEmbed.posterUrl;
        }
        resolvedVideoMetaJson = serializeVideoMeta({
          kind: parsedEmbed.isShortHint || postFormat === 'reel' ? 'short' : 'long',
          category: videoCategory,
          durationSec: videoDurationSec,
          chapters: parsedChapters,
          embedProvider: parsedEmbed.provider,
          embedUrl: parsedEmbed.embedUrl,
          challengeTag: selectedChallengeTag || undefined,
        });
      } else if (mediaType === 'video' && pendingVideoFile) {
        const idToken = await user.getIdToken();
        setVideoUploadPct(1);
        const uploaded = await uploadSocialMediaFile(pendingVideoFile, idToken, setVideoUploadPct);
        resolvedMediaUrl = uploaded.url;
        resolvedVideoMetaJson = serializeVideoMeta({
          kind: postFormat === 'reel' && (!videoDurationSec || videoDurationSec < 90) ? 'short' : 'long',
          category: videoCategory,
          durationSec: videoDurationSec,
          chapters: parsedChapters,
          challengeTag: selectedChallengeTag || undefined,
        });
      } else if (postFormat === 'video' || postFormat === 'reel' || mediaType === 'video') {
        resolvedVideoMetaJson = serializeVideoMeta({
          kind: postFormat === 'reel' ? 'short' : 'long',
          category: videoCategory,
          durationSec: videoDurationSec,
          chapters: parsedChapters,
          challengeTag: selectedChallengeTag || undefined,
        });
      }

      if (resolvedMediaUrl && resolvedMediaUrl.startsWith('blob:')) {
        resolvedMediaUrl = undefined;
      }

      const createdPostId = await createSoundDeckPost({
        authorId: user.uid,
        authorName: currentUserName,
        authorHandle: currentUserHandle,
        authorAvatar: currentUserAvatar,
        authorRole: profile?.role || 'creator',
        postFormat,
        spaceChannel: formatMeta.spaceChannel,
        title: postTitle.trim() || undefined,
        body: cleanBody,
        mediaType: externalVideoLinkInput.trim() ? 'video' : mediaType,
        mediaUrl: resolvedMediaUrl,
        mediaPosterUrl: resolvedPosterUrl,
        videoMetaJson: resolvedVideoMetaJson,
        trackTitle: attachedTrackTitle.trim() || undefined,
        bpm: attachedBpm,
        playlistId: createdPlaylistId,
        playlistTitle: createdPlaylistTitle,
        pollOptions:
          postFormat === 'poll'
            ? pollOptionInputs.map((o) => o.trim()).filter(Boolean)
            : undefined,
        editMetaJson: composerEditMetaJson || undefined,
        hashtags: parsedTags.slice(0, 8),
      });

      dispatchMentionNotifications(
        `${postTitle.trim()} ${cleanBody}`,
        createdPostId,
        postTitle.trim() || cleanBody.slice(0, 80)
      );

      clearSocialComposerDraft(user.uid);
      setSavedDraftPrompt(null);
      setPostTitle('');
      setPostBody('');
      setPostTagsInput('');
      setPollOptionInputs(['', '']);
      setMediaType('none');
      setMediaUrl('');
      setPendingVideoFile(null);
      setMediaPosterUrl('');
      setVideoDurationSec(undefined);
      setVideoChaptersText('');
      setExternalLinkOpen(false);
      setExternalVideoLinkInput('');
      setVideoUploadPct(null);
      setSelectedChallengeTag('');
      setAttachedTrackTitle('');
      setAttachedBpm(undefined);
      setAttachPlaylistOpen(false);
      setComposerPlaylistTitle('');
      setComposerSeedTrackTitle('');
      setComposerSeedStyleIdx(0);
      setComposerSeedBpm(112);
      setComposerEditMetaJson('');
      showNotice(
        'ok',
        includeCollabPlaylist
          ? 'Published post with live Collaborative Playlist.'
          : 'Published to SoundDeck Social!'
      );
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Could not publish post.');
    } finally {
      setVideoUploadPct(null);
      setPublishing(false);
    }
  };

  const handleTogglePin = async (postId: string, nextPinned: boolean) => {
    if (!user?.uid) {
      onOpenAuth();
      return;
    }
    setLivePosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, isPinned: nextPinned } : p))
    );
    if (postId.startsWith('seed_')) {
      showNotice('ok', nextPinned ? 'Post pinned to your profile.' : 'Post unpinned from your profile.');
      return;
    }
    try {
      await togglePinSoundDeckPost(postId, nextPinned);
      showNotice('ok', nextPinned ? 'Post pinned to top of your profile.' : 'Post unpinned from profile.');
    } catch (err) {
      setLivePosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, isPinned: !nextPinned } : p))
      );
      showNotice('err', err instanceof Error ? err.message : 'Could not update pin state.');
    }
  };

  const handleCreateStandalonePlaylist = async () => {
    if (!user?.uid) {
      onOpenAuth();
      return;
    }
    const cleanTitle = newPlaylistTitle.trim();
    if (!cleanTitle) {
      showNotice('err', 'Enter a name for your collaborative playlist.');
      return;
    }
    setCreatingPlaylist(true);
    try {
      const playlistId = await createSoundDeckPlaylist({
        creatorId: user.uid,
        creatorName: currentUserName,
        title: cleanTitle,
        description: newPlaylistDesc.trim() || undefined,
        contextType: 'community',
      });
      const firstTrack = newPlaylistTrackTitle.trim();
      if (firstTrack) {
        const styleInfo = PLAYLIST_GENRE_STYLES[newPlaylistStyleIdx] || PLAYLIST_GENRE_STYLES[0];
        await addTrackToSocialPlaylist(playlistId, {
          title: firstTrack,
          artistName: currentUserName,
          genre: styleInfo.genre,
          style: styleInfo.style,
          bpm: styleInfo.defaultBpm,
          addedById: user.uid,
          addedByName: currentUserName,
          currentTracksCount: 0,
        });
      }
      setNewPlaylistTitle('');
      setNewPlaylistDesc('');
      setNewPlaylistTrackTitle('');
      showNotice('ok', 'Collaborative Playlist created and live for community upvotes.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Could not create playlist.');
    } finally {
      setCreatingPlaylist(false);
    }
  };

  // Engagement Handlers: Like, Repost, Share, Bookmark
  const handleToggleLike = async (post: SoundDeckSocialPost) => {
    if (!user?.uid) {
      onOpenAuth();
      return;
    }
    const already = Boolean(likedIds[post.id]);
    const nextLiked = { ...likedIds, [post.id]: !already };
    setLikedIds(nextLiked);
    writeInteractionMap(`sounddeck_social_liked_${interactionScope}`, nextLiked);
    if (post.id.startsWith('seed_')) return;

    const nextCount = Math.max(0, post.likesCount + (already ? -1 : 1));
    try {
      await updateSoundDeckPostMetrics(post.id, { likesCount: nextCount });
      if (!already) {
        void createSoundDeckNotification({
          recipientId: post.authorId,
          actorId: user.uid,
          actorName: currentUserName,
          actorHandle: currentUserHandle,
          actorAvatar: currentUserAvatar,
          notifType: 'like',
          postId: post.id,
          postTitle: post.title || post.body.slice(0, 80),
        });
      }
    } catch {
      const reverted = { ...nextLiked, [post.id]: already };
      setLikedIds(reverted);
      writeInteractionMap(`sounddeck_social_liked_${interactionScope}`, reverted);
    }
  };

  const handleToggleRepost = async (post: SoundDeckSocialPost) => {
    if (!user?.uid) {
      onOpenAuth();
      return;
    }
    const already = Boolean(repostedIds[post.id]);
    const nextReposted = { ...repostedIds, [post.id]: !already };
    setRepostedIds(nextReposted);
    writeInteractionMap(`sounddeck_social_reposted_${interactionScope}`, nextReposted);
    if (post.id.startsWith('seed_')) return;

    const nextCount = Math.max(0, post.repostsCount + (already ? -1 : 1));
    try {
      await updateSoundDeckPostMetrics(post.id, { repostsCount: nextCount });
    } catch {
      const reverted = { ...nextReposted, [post.id]: already };
      setRepostedIds(reverted);
      writeInteractionMap(`sounddeck_social_reposted_${interactionScope}`, reverted);
    }
  };

  const handleToggleBookmark = (postId: string) => {
    const nextSaved = { ...bookmarkedIds, [postId]: !bookmarkedIds[postId] };
    setBookmarkedIds(nextSaved);
    writeInteractionMap(`sounddeck_social_saved_${interactionScope}`, nextSaved);
  };

  const handleToggleEmojiReaction = async (post: SoundDeckSocialPost, emoji: string) => {
    if (!user?.uid) {
      onOpenAuth();
      return;
    }
    if (post.id.startsWith('seed_')) {
      setSeedEmojiReactions((prev) => {
        const currentMap = prev[post.id] || post.emojiReactions || {};
        const list = currentMap[emoji] || [];
        const exists = list.includes(user.uid);
        const nextList = exists ? list.filter((id) => id !== user.uid) : [...list, user.uid];
        const nextMap = { ...currentMap };
        if (nextList.length > 0) nextMap[emoji] = nextList;
        else delete nextMap[emoji];
        return { ...prev, [post.id]: nextMap };
      });
      return;
    }
    try {
      const alreadyReacted = Boolean(post.emojiReactions?.[emoji]?.includes(user.uid));
      await toggleSocialPostEmojiReaction(post.id, emoji, user.uid);
      if (!alreadyReacted) {
        void createSoundDeckNotification({
          recipientId: post.authorId,
          actorId: user.uid,
          actorName: currentUserName,
          actorHandle: currentUserHandle,
          actorAvatar: currentUserAvatar,
          notifType: 'reaction',
          emoji,
          postId: post.id,
          postTitle: post.title || post.body.slice(0, 80),
        });
      }
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Could not update emoji reaction.');
    }
  };

  const handleRecordShareLink = async (post: SoundDeckSocialPost) => {
    if (!user?.uid || post.id.startsWith('seed_')) {
      showNotice('ok', 'Post link copied and ready to share.');
      return;
    }
    try {
      await updateSoundDeckPostMetrics(post.id, {
        sharesCount: (post.sharesCount || 0) + 1,
      });
    } catch {
      // ignore metric increment errors on link copy
    }
  };

  const handleShareToFeed = async (post: SoundDeckSocialPost, quoteNote: string) => {
    if (!user?.uid) {
      onOpenAuth();
      return;
    }
    const excerpt = post.title ? `${post.title}\n${post.body}` : post.body;
    const sharedBody = quoteNote
      ? `${quoteNote}\n\nShared from ${post.authorName} (${post.authorHandle}):\n"${excerpt.slice(0, 400)}"`
      : `Shared from ${post.authorName} (${post.authorHandle}):\n"${excerpt.slice(0, 480)}"`;

    await createSoundDeckPost({
      authorId: user.uid,
      authorName: currentUserName,
      authorHandle: currentUserHandle,
      authorAvatar: currentUserAvatar,
      authorRole: profile?.role || 'creator',
      postFormat: 'thread',
      spaceChannel: 'feed',
      title: post.title ? `Shared: ${post.title.slice(0, 120)}` : undefined,
      body: sharedBody,
      mediaType: post.mediaType === 'audio' ? 'audio' : 'none',
      mediaPosterUrl: post.mediaPosterUrl,
      trackTitle: post.trackTitle,
      bpm: post.bpm,
      hashtags: post.hashtags,
    });

    if (!post.id.startsWith('seed_')) {
      await updateSoundDeckPostMetrics(post.id, {
        sharesCount: (post.sharesCount || 0) + 1,
      });
    }
    showNotice('ok', `Shared ${post.authorName}'s post to your SoundDeck Social feed.`);
  };

  const handleShareToChatTarget = async (
    post: SoundDeckSocialPost,
    target:
      | { kind: 'channel'; roomId: string; roomName: string }
      | { kind: 'dm'; uid: string; name: string },
    note: string
  ) => {
    if (!user?.uid) {
      onOpenAuth();
      return;
    }
    const summary = post.title || post.body.slice(0, 140);
    const shareMessage = [
      note,
      `Shared post by ${post.authorName} (${post.authorHandle}): "${summary}"`,
    ]
      .filter(Boolean)
      .join('\n\n');

    if (target.kind === 'dm') {
      await sendSoundDeckMessage({
        roomId: buildDmRoomId(user.uid, target.uid),
        roomType: 'dm',
        senderId: user.uid,
        senderName: currentUserName,
        senderAvatar: currentUserAvatar,
        text: shareMessage,
        participants: [user.uid, target.uid],
        isPublicChannel: false,
      });
      showNotice('ok', `Sent post to ${target.name}.`);
    } else {
      await sendSoundDeckMessage({
        roomId: target.roomId,
        roomType: 'channel',
        senderId: user.uid,
        senderName: currentUserName,
        senderAvatar: currentUserAvatar,
        text: shareMessage,
        participants: [],
        isPublicChannel: true,
      });
      showNotice('ok', `Shared post in #${target.roomName}.`);
    }

    if (!post.id.startsWith('seed_')) {
      await updateSoundDeckPostMetrics(post.id, {
        sharesCount: (post.sharesCount || 0) + 1,
      });
    }
  };

  const handleToggleFollow = async (targetId: string, targetName: string) => {
    if (!user?.uid) {
      onOpenAuth();
      return;
    }
    if (targetId === user.uid) return;
    const isFollowing = myFollowingSet.has(targetId);
    try {
      if (isFollowing) {
        await disconnectSoundDeckUser(user.uid, targetId);
        showNotice('ok', `Disconnected from ${targetName}.`);
      } else {
        await connectSoundDeckUser({
          followerId: user.uid,
          targetId,
          followerName: currentUserName,
          targetName,
        });
        void createSoundDeckNotification({
          recipientId: targetId,
          actorId: user.uid,
          actorName: currentUserName,
          actorHandle: currentUserHandle,
          actorAvatar: currentUserAvatar,
          notifType: 'follow',
        });
        showNotice('ok', `Connected with ${targetName}.`);
      }
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Could not update connection.');
    }
  };

  const handleOpenDmWithPerson = (targetId: string, targetName: string) => {
    setSelectedDmTarget({ uid: targetId, name: targetName });
    setActiveSection('messages');
  };

  const handlePublishStory = async (payload: {
    caption: string;
    mediaType: 'text' | 'image' | 'video' | 'audio';
    mediaUrl?: string;
    bgTheme: SoundDeckStoryBgTheme;
  }) => {
    if (!user?.uid) {
      onOpenAuth();
      return;
    }
    await createSoundDeckStory({
      authorId: user.uid,
      authorName: currentUserName,
      authorAvatar: currentUserAvatar,
      ...payload,
    });
    showNotice('ok', '24h Status published to Stories.');
  };

  const handleReplyFromStory = async (
    authorId: string,
    authorName: string,
    replyText: string
  ) => {
    if (!user?.uid) {
      onOpenAuth();
      return;
    }
    await sendSoundDeckMessage({
      roomId: buildDmRoomId(user.uid, authorId),
      roomType: 'dm',
      senderId: user.uid,
      senderName: currentUserName,
      senderAvatar: currentUserAvatar,
      text: replyText,
      participants: [user.uid, authorId],
      isPublicChannel: false,
    });
    showNotice('ok', `Status reply sent to ${authorName}.`);
  };

  // Filtered Feed Posts per active section & search
  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allPosts.filter((p) => {
      if (selectedHashtag && !p.hashtags.some((t) => t.toLowerCase() === selectedHashtag.toLowerCase())) {
        return false;
      }

      if (activeSection === 'videos') {
        if (!['video', 'reel', 'livestream'].includes(p.postFormat) && p.mediaType !== 'video') {
          return false;
        }
      } else if (activeSection === 'playlists') {
        if (p.postFormat !== 'playlist' && !p.playlistId) {
          return false;
        }
      } else if (activeSection === 'threads') {
        if (!['thread', 'news', 'post'].includes(p.postFormat)) {
          return false;
        }
      } else if (activeSection === 'communities') {
        if (!['discussion', 'question'].includes(p.postFormat)) {
          return false;
        }
      } else if (activeSection === 'boards') {
        if (!['pin', 'pro', 'photo'].includes(p.postFormat)) {
          return false;
        }
      } else if (activeSection === 'feed') {
        if (feedFilter === 'my_profile' && p.authorId !== user?.uid) {
          return false;
        }
        if (feedFilter === 'following' && !myFollowingSet.has(p.authorId) && p.authorId !== user?.uid) {
          return false;
        }
        if (feedFilter === 'saved' && !bookmarkedIds[p.id]) {
          return false;
        }
        if (feedFilter === 'photos' && p.mediaType !== 'image' && p.postFormat !== 'photo' && p.postFormat !== 'pin') {
          return false;
        }
        if (feedFilter === 'blogs' && p.postFormat !== 'blog' && p.postFormat !== 'news') {
          return false;
        }
      }

      if (q) {
        const hay = `${p.authorName} ${p.authorHandle} ${p.title || ''} ${p.body} ${p.hashtags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    }).sort((a, b) => {
      if (highlightedPostId) {
        if (a.id === highlightedPostId && b.id !== highlightedPostId) return -1;
        if (b.id === highlightedPostId && a.id !== highlightedPostId) return 1;
      }
      if (feedFilter === 'my_profile' || Boolean(a.isPinned !== b.isPinned)) {
        if (Boolean(a.isPinned) && !b.isPinned) return -1;
        if (!a.isPinned && Boolean(b.isPinned)) return 1;
      }
      return b.createdAtMs - a.createdAtMs;
    });
  }, [
    allPosts,
    activeSection,
    feedFilter,
    searchQuery,
    selectedHashtag,
    myFollowingSet,
    user?.uid,
    bookmarkedIds,
    highlightedPostId,
  ]);

  const filteredPeople = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return peopleDirectory;
    return peopleDirectory.filter((person) =>
      `${person.displayName} ${person.handle} ${person.role} ${person.bio || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [peopleDirectory, searchQuery]);

  const filteredPopoverNotifs = useMemo(() => {
    if (notifPopoverFilter === 'all') return mergedNotifications;
    if (notifPopoverFilter === 'follows') {
      return mergedNotifications.filter((n) => n.notifType === 'follow');
    }
    if (notifPopoverFilter === 'comments') {
      return mergedNotifications.filter((n) => n.notifType === 'comment');
    }
    if (notifPopoverFilter === 'mentions') {
      return mergedNotifications.filter((n) => n.notifType === 'mention');
    }
    return mergedNotifications.filter(
      (n) => n.notifType === 'like' || n.notifType === 'reaction' || n.notifType === 'duet'
    );
  }, [mergedNotifications, notifPopoverFilter]);

  const hideRightSidebar =
    activeSection === 'videos' || activeSection === 'messages' || activeSection === 'live';

  return (
    <div className="space-y-4">
      {/* Instagram-Style Unified Top Social Header Bar */}
      <header className="rounded-xl border border-[#232833] bg-[#13161B] px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 relative z-30">
        <div className="flex items-center justify-between lg:justify-start gap-3">
          <button
            type="button"
            onClick={() => {
              setActiveSection('feed');
              setFeedFilter('all');
            }}
            className="flex items-center gap-2.5 text-left group"
          >
            <span className="w-8 h-8 rounded-lg bg-gradient-to-tr from-amber-500 via-rose-500 to-fuchsia-600 p-[1.5px] shrink-0">
              <span className="w-full h-full rounded-[6.5px] bg-[#0B0D10] flex items-center justify-center">
                <Sparkles className="w-4 h-4 text-amber-400" />
              </span>
            </span>
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-100 leading-none">
                SoundDeck Social
              </h2>
              <span className="text-[11px] text-slate-400">
                Feed, Reels, Stories &amp; DMs
              </span>
            </div>
          </button>

          {/* Compact IG Mode Pills on Mobile/Tablet Header */}
          <div className="flex lg:hidden items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setVideosInitialMode('reels');
                setActiveSection('videos');
              }}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 whitespace-nowrap ${
                activeSection === 'videos' && videosInitialMode === 'reels'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-[#0B0D10] border border-[#232833] text-slate-200'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              <span>Reels</span>
            </button>
          </div>
        </div>

        {/* Centered Instagram Search Bar */}
        <div className="relative flex-1 lg:max-w-sm">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search creators, reels, #tags, @mentions..."
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60"
          />
        </div>

        {/* Right Header Actions: Create, Reels, Live, IG Notification Panel, QR, Auth */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setActiveSection('feed');
              setCapCutEditorOpen(true);
            }}
            className="px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-colors"
            title="Create edited Photo or 9:16 Reel in CapCut Studio"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Create</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setVideosInitialMode('reels');
              setActiveSection('videos');
            }}
            className={`px-3 py-2 rounded-lg border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              activeSection === 'videos'
                ? 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                : 'bg-[#0B0D10] hover:bg-[#1B2028] border-[#232833] text-slate-200'
            }`}
            title="Swipe & scroll vertical 9:16 Reels"
          >
            <Film className="w-3.5 h-3.5 text-rose-400" />
            <span>Reels Scroll</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('live')}
            className={`px-3 py-2 rounded-lg border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              activeSection === 'live' || webRtcLive.hostedRoom
                ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                : 'bg-[#0B0D10] hover:bg-[#1B2028] border-[#232833] text-emerald-300'
            }`}
          >
            <Radio className="w-3.5 h-3.5 shrink-0" />
            <span className="tabular-nums">
              {webRtcLive.hostedRoom
                ? `Live (${webRtcLive.hostedRoom.viewerCount})`
                : webRtcLive.liveRooms.length > 0
                ? `Live (${webRtcLive.liveRooms.length})`
                : 'Live'}
            </span>
          </button>

          {/* Centralized Instagram-Style Header Notification Panel */}
          <div className="relative" ref={notifPopoverRef}>
            <button
              type="button"
              onClick={() => setNotifPopoverOpen((v) => !v)}
              aria-expanded={notifPopoverOpen}
              aria-label="Open activity notifications panel"
              className={`px-3 py-2 rounded-lg border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                notifPopoverOpen || activeSection === 'notifications'
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : unreadNotificationsCount > 0
                  ? 'bg-amber-500/10 hover:bg-amber-500/20 border-amber-500/40 text-amber-300'
                  : 'bg-[#0B0D10] hover:bg-[#1B2028] border-[#232833] text-slate-200'
              }`}
              title="Notifications: Follows, Comments, Mentions & Likes"
            >
              <Bell className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Activity</span>
              {unreadNotificationsCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                    notifPopoverOpen || activeSection === 'notifications'
                      ? 'bg-slate-950 text-amber-300'
                      : 'bg-rose-500 text-white'
                  }`}
                >
                  {unreadNotificationsCount}
                </span>
              )}
            </button>

            {notifPopoverOpen && (
              <div
                role="dialog"
                aria-label="Notifications Activity Panel"
                className="absolute right-0 top-full mt-2 w-[360px] max-w-[92vw] rounded-2xl border border-[#2C3342] bg-[#13161B] shadow-2xl overflow-hidden z-50"
              >
                <div className="px-4 py-3 border-b border-[#232833] flex items-center justify-between gap-2 bg-[#0B0D10]">
                  <div className="flex items-center gap-2">
                    <Heart className="w-4 h-4 text-rose-400" />
                    <span className="text-sm font-bold text-slate-100">Notifications</span>
                    {unreadNotificationsCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-bold tabular-nums">
                        {unreadNotificationsCount} new
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {unreadNotificationsCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllNotificationsRead}
                        className="text-[11px] font-semibold text-amber-400 hover:text-amber-300 whitespace-nowrap"
                      >
                        Mark all read
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setNotifPopoverOpen(false)}
                      aria-label="Close notifications panel"
                      className="p-1 rounded-md text-slate-400 hover:text-slate-100"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Quick Filter Tabs */}
                <div className="px-3 py-2 border-b border-[#232833] flex items-center gap-1 overflow-x-auto no-scrollbar bg-[#13161B]">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'follows', label: 'Follows' },
                      { id: 'comments', label: 'Comments' },
                      { id: 'mentions', label: '@Mentions' },
                      { id: 'likes', label: 'Likes' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setNotifPopoverFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        notifPopoverFilter === tab.id
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-[#0B0D10] text-slate-400 hover:text-slate-100 border border-[#232833]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {/* Activity List */}
                <div className="max-h-[340px] overflow-y-auto divide-y divide-[#232833]/70">
                  {filteredPopoverNotifs.length === 0 ? (
                    <div className="py-10 px-4 text-center text-xs text-slate-400">
                      No notifications in this filter yet.
                    </div>
                  ) : (
                    filteredPopoverNotifs.slice(0, 25).map((item) => {
                      const isFollowingBack = myFollowingSet.has(item.actorId);
                      const diffMin = Math.max(1, Math.floor((Date.now() - item.createdAtMs) / 60000));
                      const ageText =
                        diffMin < 60
                          ? `${diffMin}m`
                          : diffMin < 1440
                          ? `${Math.floor(diffMin / 60)}h`
                          : `${Math.floor(diffMin / 1440)}d`;

                      return (
                        <div
                          key={item.id}
                          onClick={() => {
                            handleMarkNotificationRead(item.id);
                            if (item.postId) {
                              setHighlightedPostId(item.postId);
                              setActiveSection('feed');
                              setNotifPopoverOpen(false);
                            }
                          }}
                          className={`px-3.5 py-2.5 flex items-start gap-2.5 cursor-pointer transition-colors ${
                            item.isRead
                              ? 'hover:bg-[#1B2028]/70'
                              : 'bg-amber-500/5 hover:bg-amber-500/10'
                          }`}
                        >
                          <div className="relative shrink-0">
                            <div className="w-9 h-9 rounded-full bg-[#0B0D10] border border-[#2C3342] overflow-hidden flex items-center justify-center text-xs font-bold text-amber-300">
                              {item.actorAvatar ? (
                                <img
                                  src={item.actorAvatar}
                                  alt={item.actorName}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                item.actorName.slice(0, 1).toUpperCase()
                              )}
                            </div>
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full border border-[#13161B] flex items-center justify-center text-[9px] ${
                                item.notifType === 'follow'
                                  ? 'bg-emerald-500 text-slate-950'
                                  : item.notifType === 'comment'
                                  ? 'bg-sky-500 text-slate-950'
                                  : item.notifType === 'mention'
                                  ? 'bg-cyan-400 text-slate-950 font-bold'
                                  : 'bg-rose-500 text-white'
                              }`}
                            >
                              {item.notifType === 'follow' ? (
                                <UserPlus className="w-2.5 h-2.5" />
                              ) : item.notifType === 'comment' ? (
                                <MessageCircle className="w-2.5 h-2.5" />
                              ) : item.notifType === 'mention' ? (
                                '@'
                              ) : (
                                <Heart className="w-2.5 h-2.5 fill-current" />
                              )}
                            </span>
                          </div>

                          <div className="min-w-0 flex-1 space-y-0.5">
                            <p className="text-xs text-slate-200 leading-snug emoji-native">
                              <strong className="text-slate-100">{item.actorName}</strong>{' '}
                              {item.notifType === 'follow'
                                ? 'started following you.'
                                : item.notifType === 'comment'
                                ? 'commented on your post:'
                                : item.notifType === 'mention'
                                ? 'mentioned you:'
                                : item.notifType === 'duet'
                                ? 'remixed a Duet with you'
                                : item.notifType === 'reaction'
                                ? `reacted ${item.emoji || '🔥'} to your post`
                                : 'liked your post'}{' '}
                              <span className="text-slate-500 font-mono text-[10px]">· {ageText}</span>
                            </p>
                            {item.previewText && (
                              <p className="text-[11px] text-slate-400 line-clamp-2 emoji-native">
                                “{item.previewText}”
                              </p>
                            )}
                            {item.postTitle && !item.previewText && (
                              <p className="text-[11px] text-amber-300/90 truncate emoji-native">
                                {item.postTitle}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {item.notifType === 'follow' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleMarkNotificationRead(item.id);
                                  handleToggleFollow(item.actorId, item.actorName);
                                }}
                                className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold transition-colors whitespace-nowrap ${
                                  isFollowingBack
                                    ? 'bg-[#0B0D10] border border-[#232833] text-slate-300'
                                    : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                                }`}
                              >
                                {isFollowingBack ? 'Following' : 'Follow'}
                              </button>
                            )}
                            {!item.isRead && (
                              <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Footer */}
                <div className="p-2.5 border-t border-[#232833] bg-[#0B0D10]">
                  <button
                    type="button"
                    onClick={() => {
                      setNotifPopoverOpen(false);
                      setActiveSection('notifications');
                    }}
                    className="w-full py-2 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-xs font-semibold text-amber-300 transition-colors"
                  >
                    Open Full Activity &amp; Timeframe Panel
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() =>
              setQrShareState({ isOpen: true, mode: 'profile', spaceId: initialSpaceId || null })
            }
            className="px-2.5 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-amber-300 flex items-center gap-1 whitespace-nowrap transition-colors"
            title="Generate scannable QR code for profile or Studio Space"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">QR</span>
          </button>

          <button
            type="button"
            onClick={() => setRemoverModalOpen(true)}
            className="px-2.5 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-rose-500/30 text-xs font-medium text-rose-300 flex items-center gap-1 whitespace-nowrap transition-colors"
            title="Bulk remove unwanted posts & reels"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Remover</span>
          </button>

          {user ? (
            <button
              type="button"
              disabled={authBusy}
              onClick={handleSignOut}
              className="px-3 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <LogOut className="w-3.5 h-3.5 text-slate-400" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={authBusy}
              onClick={handleGoogleSignIn}
              className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>{authBusy ? 'Signing in...' : 'Sign In'}</span>
            </button>
          )}
        </div>
      </header>

      {/* Transient Feedback Notice */}
      {notice && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
            notice.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/35 text-rose-300'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notification"
            className="text-slate-400 hover:text-slate-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Instagram-Structured 3-Column Social Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Sticky Instagram Navigation Rail */}
        <aside className="lg:col-span-3 lg:sticky lg:top-4 space-y-4">
          {/* Instagram Profile Switcher / Synced Google Identity Card */}
          <div className="rounded-xl border border-[#232833] bg-[#13161B] p-4 space-y-3">
            {user ? (
              <>
                <div className="flex items-center gap-3">
                  <div className="p-[2px] rounded-full bg-gradient-to-tr from-amber-500 via-rose-500 to-fuchsia-600 shrink-0">
                    <div className="w-11 h-11 rounded-full bg-[#0B0D10] overflow-hidden flex items-center justify-center text-sm font-semibold text-amber-300">
                      {currentUserAvatar ? (
                        <img
                          src={currentUserAvatar}
                          alt={currentUserName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        currentUserName.slice(0, 1).toUpperCase()
                      )}
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-100 truncate">
                      {currentUserName}
                    </div>
                    <div className="text-xs text-slate-400 truncate">
                      {currentUserHandle}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1 text-center pt-2 border-t border-[#232833] tabular-nums">
                  <div>
                    <div className="text-xs font-bold text-slate-100">{myPostsCount}</div>
                    <div className="text-[10px] text-slate-400">Posts</div>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-slate-100">{myFollowersCount}</div>
                    <div className="text-[10px] text-slate-400">Followers</div>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-slate-100">{myFollowingSet.size}</div>
                    <div className="text-[10px] text-slate-400">Following</div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSection('feed');
                      setFeedFilter('my_profile');
                    }}
                    className="flex-1 px-3 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-amber-300 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Pin className="w-3.5 h-3.5" />
                    <span>My Profile</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenAuth}
                    className="px-3 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-200 transition-colors"
                  >
                    Account
                  </button>
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-100">
                    Sync Your Google Account
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Sign in once to share posts, 24h stories, vertical reels, follow creators, and chat live across SoundDeck.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleGoogleSignIn}
                  className="w-full px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{authBusy ? 'Connecting Google...' : 'Continue with Google'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Instagram Left Navigation Rail */}
          <nav
            aria-label="SoundDeck Social sections"
            className="rounded-xl border border-[#232833] bg-[#13161B] p-2 space-y-1"
          >
            {/* Dedicated Vertical Reels Scroll Shortcut */}
            <button
              type="button"
              onClick={() => {
                setVideosInitialMode('reels');
                setActiveSection('videos');
                setSelectedHashtag(null);
              }}
              className={`w-full px-3 py-2.5 rounded-lg text-left flex items-center gap-3 transition-colors ${
                activeSection === 'videos' && videosInitialMode === 'reels'
                  ? 'bg-gradient-to-r from-amber-500 to-rose-500 text-slate-950 font-bold'
                  : 'text-slate-200 hover:bg-[#1B2028]'
              }`}
            >
              <Film
                className={`w-4 h-4 shrink-0 ${
                  activeSection === 'videos' && videosInitialMode === 'reels'
                    ? 'text-slate-950'
                    : 'text-rose-400'
                }`}
              />
              <span className="text-xs font-semibold flex-1 truncate">Reels (Vertical Scroll)</span>
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                  activeSection === 'videos' && videosInitialMode === 'reels'
                    ? 'bg-slate-950/20 text-slate-950'
                    : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                9:16
              </span>
            </button>

            {SOCIAL_SECTIONS.map((sec) => {
              const Icon = SECTION_ICONS[sec.id];
              const active =
                activeSection === sec.id &&
                !(sec.id === 'videos' && videosInitialMode === 'reels');
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => {
                    if (sec.id === 'videos') {
                      setVideosInitialMode('foryou');
                    }
                    setActiveSection(sec.id);
                    setSelectedHashtag(null);
                  }}
                  className={`w-full px-3 py-2 rounded-lg text-left flex items-center gap-3 transition-colors ${
                    active
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:bg-[#1B2028]'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${active ? 'text-slate-950' : 'text-amber-400'}`}
                  />
                  <span className="text-xs font-medium flex-1 truncate">{sec.label}</span>
                  {sec.id === 'stories' && unseenStatusesCount > 0 && (
                    <span
                      className={`text-[11px] font-mono tabular-nums shrink-0 ${
                        active ? 'text-slate-950' : 'text-emerald-400'
                      }`}
                    >
                      {unseenStatusesCount}
                    </span>
                  )}
                  {sec.id === 'live' && webRtcLive.liveRooms.length > 0 && (
                    <span
                      className={`text-[11px] font-mono tabular-nums shrink-0 ${
                        active ? 'text-slate-950' : 'text-emerald-400'
                      }`}
                    >
                      {webRtcLive.liveRooms.length} live
                    </span>
                  )}
                  {sec.id === 'notifications' && unreadNotificationsCount > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums shrink-0 ${
                        active ? 'bg-slate-950 text-amber-300' : 'bg-rose-500 text-white'
                      }`}
                    >
                      {unreadNotificationsCount}
                    </span>
                  )}
                  {sec.id === 'playlists' && livePlaylists.length > 0 && (
                    <span
                      className={`text-[11px] font-mono tabular-nums shrink-0 ${
                        active ? 'text-slate-950' : 'text-amber-400'
                      }`}
                    >
                      {livePlaylists.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Center Main Viewport (Expands wider on Reels/Watch, Messages & Live like Instagram) */}
        <section
          className={`${hideRightSidebar ? 'lg:col-span-9' : 'lg:col-span-6'} space-y-4 min-w-0`}
        >
          {/* 24h Status & Stories Strip (Real Firebase Stories Only) */}
          {(activeSection === 'feed' || activeSection === 'stories') && (
            <div className="rounded-xl border border-[#232833] bg-[#13161B] p-4">
              <SoundDeckStoryBar
                stories={allStories}
                currentUserId={user?.uid}
                currentUserName={currentUserName}
                currentUserAvatar={currentUserAvatar}
                canWrite={Boolean(user)}
                seenStoryIds={effectiveSeenStoryIds}
                activeTrackTitle={activeTrackTitle}
                studioBpm={studioBpm}
                storyOpenRequest={effectiveStoryOpenRequest}
                onMarkStorySeen={handleMarkStorySeen}
                onRequireAuth={onOpenAuth}
                onPublishStory={handlePublishStory}
                onDeleteStory={async (id) => {
                  await deleteSoundDeckStory(id);
                  showNotice('ok', 'Status removed.');
                }}
                onReplyToAuthor={handleReplyFromStory}
              />
            </div>
          )}

          {/* Active Broadcaster Indicator Banner when browsing outside Live section */}
          {webRtcLive.hostedRoom && activeSection !== 'live' && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-emerald-200 tabular-nums">
                <Radio className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  Broadcasting live: <strong>{webRtcLive.hostedRoom.title}</strong> ·{' '}
                  {webRtcLive.hostedRoom.viewerCount}{' '}
                  {webRtcLive.hostedRoom.viewerCount === 1 ? 'viewer' : 'viewers'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveSection('live')}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold"
                >
                  Open Live Stage
                </button>
                <button
                  type="button"
                  onClick={() => webRtcLive.stopBroadcast()}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
                >
                  End
                </button>
              </div>
            </div>
          )}

          {/* Unified Zero-Friction Multi-Format Post Composer & Global Youth Challenge Strip */}
          {activeSection !== 'live' && activeSection !== 'spaces' && activeSection !== 'messages' && activeSection !== 'people' && activeSection !== 'notifications' && (
            <div className="rounded-xl border border-[#232833] bg-[#13161B] p-4 space-y-3">
              {/* Saved Draft Restore Prompt */}
              {savedDraftPrompt && !postBody.trim() && (
                <div className="rounded-lg bg-amber-500/10 border border-amber-500/35 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <span className="text-amber-200 truncate">
                    Unsaved draft found: "{(savedDraftPrompt.postTitle || savedDraftPrompt.postBody).slice(0, 48)}..."
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setPostFormat((savedDraftPrompt.postFormat as SoundDeckPostFormat) || 'post');
                        setPostTitle(savedDraftPrompt.postTitle);
                        setPostBody(savedDraftPrompt.postBody);
                        setPostTagsInput(savedDraftPrompt.postTagsInput);
                        setVideoCategory(savedDraftPrompt.videoCategory);
                        setVideoChaptersText(savedDraftPrompt.chaptersText);
                        setSelectedChallengeTag(savedDraftPrompt.challengeTag || '');
                        setSavedDraftPrompt(null);
                      }}
                      className="text-amber-300 font-semibold hover:underline"
                    >
                      Restore
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        clearSocialComposerDraft(user?.uid);
                        setSavedDraftPrompt(null);
                      }}
                      className="text-slate-400 hover:text-slate-200"
                    >
                      Discard
                    </button>
                  </div>
                </div>
              )}

              {/* Fast-Track 1-Tap Creator Format Launchers */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setPostFormat('post');
                    setExternalLinkOpen(false);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    postFormat === 'post'
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'bg-[#0B0D10] border-[#232833] text-slate-200 hover:bg-[#1B2028]'
                  }`}
                >
                  Quick Post
                </button>
                <button
                  type="button"
                  onClick={() => setPostFormat('reel')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    postFormat === 'reel'
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'bg-[#0B0D10] border-[#232833] text-slate-200 hover:bg-[#1B2028]'
                  }`}
                >
                  Short Reel (9:16)
                </button>
                <button
                  type="button"
                  onClick={() => setPostFormat('video')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    postFormat === 'video'
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'bg-[#0B0D10] border-[#232833] text-slate-200 hover:bg-[#1B2028]'
                  }`}
                >
                  Long Video (YouTube-style)
                </button>
                <button
                  type="button"
                  onClick={() => setRecorderModal({ isOpen: true, mode: 'long_16_9' })}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 flex items-center gap-1.5 transition-colors"
                >
                  <Video className="w-3.5 h-3.5" />
                  <span>Record Camera / Screen</span>
                </button>
              </div>

              {/* Global Youth Challenge Prompts */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <span className="text-[11px] font-semibold text-amber-400 shrink-0 mr-1">
                  Global Drops:
                </span>
                {YOUTH_GLOBAL_CHALLENGES.map((ch) => {
                  const active = selectedChallengeTag === ch.tag;
                  return (
                    <button
                      key={ch.tag}
                      type="button"
                      onClick={() => {
                        setSelectedChallengeTag(active ? '' : ch.tag);
                        if (!active) {
                          setPostFormat(ch.recommendedFormat);
                          if (!postTitle.trim()) setPostTitle(ch.title);
                          if (!postBody.trim()) setPostBody(ch.prompt);
                        }
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 border transition-colors ${
                        active
                          ? 'bg-amber-500/20 border-amber-500/60 text-amber-200 font-semibold'
                          : 'bg-[#0B0D10] border-[#232833] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      #{ch.tag}
                    </button>
                  );
                })}
              </div>

              {/* Full format selector */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {SOCIAL_FORMAT_OPTIONS.map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => setPostFormat(fmt.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      postFormat === fmt.id
                        ? 'bg-amber-500/25 border border-amber-500/50 text-amber-300 font-semibold'
                        : 'bg-[#0B0D10] text-slate-400 hover:text-slate-200 border border-[#232833]'
                    }`}
                  >
                    {fmt.label}
                  </button>
                ))}
              </div>

              {(postFormat === 'video' ||
                postFormat === 'reel' ||
                postFormat === 'livestream' ||
                postFormat === 'playlist' ||
                postFormat === 'question' ||
                postFormat === 'blog' ||
                postFormat === 'pro' ||
                postFormat === 'discussion' ||
                postFormat === 'pin' ||
                postTitle.trim().length > 0) && (
                <input
                  type="text"
                  value={postTitle}
                  onChange={(e) => setPostTitle(e.target.value)}
                  maxLength={140}
                  placeholder={
                    postFormat === 'question'
                      ? 'Ask your question concisely...'
                      : postFormat === 'playlist'
                      ? 'Headline for your collaborative playlist post...'
                      : postFormat === 'pro'
                      ? 'Collaboration role or opportunity headline...'
                      : postFormat === 'video'
                      ? 'Episode or Long Video Title (e.g. Full 25-Min Breakdown)...'
                      : 'Add a headline or video title...'
                  }
                  className="w-full px-3.5 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-sm font-medium text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60 emoji-native"
                />
              )}

              <textarea
                value={postBody}
                onChange={(e) => setPostBody(e.target.value)}
                rows={3}
                maxLength={3000}
                placeholder={
                  SOCIAL_FORMAT_OPTIONS.find((f) => f.id === postFormat)?.hint ||
                  'Share what you are creating, listening to, or tag @creator...'
                }
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60 resize-y emoji-native"
              />

              {/* Quick @Mention Hint */}
              {peopleDirectory.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar text-[11px] text-slate-400">
                  <AtSign className="w-3 h-3 text-cyan-400 shrink-0" />
                  <span className="shrink-0">Mention:</span>
                  {peopleDirectory.slice(0, 5).map((person) => (
                    <button
                      key={person.uid}
                      type="button"
                      onClick={() =>
                        setPostBody((prev) =>
                          prev.trimEnd() ? `${prev.trimEnd()} ${person.handle} ` : `${person.handle} `
                        )
                      }
                      className="px-2 py-0.5 rounded bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-cyan-300 shrink-0 transition-colors"
                    >
                      {person.handle}
                    </button>
                  ))}
                </div>
              )}

              {/* Long-Form Video & Reel Metadata Drawer (Category, YouTube Link, Chapters) */}
              {(postFormat === 'video' || postFormat === 'reel' || mediaType === 'video' || externalLinkOpen) && (
                <div className="space-y-2.5 p-3 rounded-lg bg-[#0B0D10] border border-[#232833]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <select
                        value={videoCategory}
                        onChange={(e) => setVideoCategory(e.target.value)}
                        aria-label="Video category"
                        className="px-2.5 py-1.5 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                      >
                        {SOCIAL_VIDEO_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                      {videoDurationSec && (
                        <span className="text-[11px] font-mono text-emerald-400">
                          Duration: {formatDurationClock(videoDurationSec)}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setExternalLinkOpen((v) => !v)}
                      className="text-xs text-amber-400 hover:text-amber-300 font-medium"
                    >
                      {externalLinkOpen ? 'Hide YouTube/URL Box' : '+ Paste YouTube / Video URL'}
                    </button>
                  </div>

                  {externalLinkOpen && (
                    <input
                      type="url"
                      value={externalVideoLinkInput}
                      onChange={(e) => {
                        setExternalVideoLinkInput(e.target.value);
                        if (e.target.value.trim()) {
                          setPendingVideoFile(null);
                          setMediaType('video');
                        }
                      }}
                      placeholder="Paste https://youtube.com/watch?v=... or Vimeo or direct MP4 link"
                      className="w-full px-3 py-1.5 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                    />
                  )}

                  {postFormat === 'video' && (
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Video Chapters (optional — one per line: MM:SS Chapter Title)
                      </label>
                      <textarea
                        value={videoChaptersText}
                        onChange={(e) => setVideoChaptersText(e.target.value)}
                        rows={2}
                        placeholder={'00:00 Opening Story\n04:20 Studio Tour\n12:00 Full Demo'}
                        className="w-full px-3 py-1.5 rounded-lg bg-[#13161B] border border-[#232833] font-mono text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500 resize-none"
                      />
                    </div>
                  )}

                  {videoUploadPct !== null && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] font-mono text-amber-300">
                        <span>Uploading video to SoundDeck Watch...</span>
                        <span>{videoUploadPct}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#13161B] overflow-hidden">
                        <div
                          className="h-full bg-amber-500 transition-all"
                          style={{ width: `${videoUploadPct}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Collaborative Playlist Attachment Builder */}
              {(postFormat === 'playlist' || attachPlaylistOpen) && (
                <div className="space-y-2.5 p-3 rounded-lg bg-[#0B0D10] border border-amber-500/35">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                      <ListMusic className="w-3.5 h-3.5" />
                      <span>Collaborative Upvote Playlist Attachment</span>
                    </span>
                    {postFormat !== 'playlist' && (
                      <button
                        type="button"
                        onClick={() => setAttachPlaylistOpen(false)}
                        className="text-xs text-slate-400 hover:text-slate-200"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={composerPlaylistTitle}
                      onChange={(e) => setComposerPlaylistTitle(e.target.value)}
                      maxLength={120}
                      placeholder="Queue name (e.g. Friday Afrobeats Cypher)"
                      className="px-3 py-1.5 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                    />
                    <input
                      type="text"
                      value={composerSeedTrackTitle}
                      onChange={(e) => setComposerSeedTrackTitle(e.target.value)}
                      maxLength={120}
                      placeholder="First seed track title (optional)"
                      className="px-3 py-1.5 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={composerSeedStyleIdx}
                      onChange={(e) => {
                        const idx = Number(e.target.value);
                        setComposerSeedStyleIdx(idx);
                        const item = PLAYLIST_GENRE_STYLES[idx];
                        if (item) setComposerSeedBpm(item.defaultBpm);
                      }}
                      aria-label="Seed track genre"
                      className="px-3 py-1.5 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                    >
                      {PLAYLIST_GENRE_STYLES.map((item, idx) => (
                        <option key={item.style} value={idx}>
                          {item.genre}
                        </option>
                      ))}
                    </select>
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-300 bg-[#13161B] border border-[#232833] rounded-lg px-2.5 py-1.5 tabular-nums">
                      <span>BPM</span>
                      <input
                        type="number"
                        min={60}
                        max={200}
                        value={composerSeedBpm}
                        onChange={(e) => setComposerSeedBpm(Number(e.target.value) || 112)}
                        className="w-12 bg-transparent text-xs text-amber-300 font-mono focus:outline-none"
                      />
                    </label>
                    <span className="text-[11px] text-slate-400">
                      Listeners can queue songs &amp; upvote to set playback order.
                    </span>
                  </div>
                </div>
              )}

              {/* Poll Options Builder */}
              {postFormat === 'poll' && (
                <div className="space-y-2 p-3 rounded-lg bg-[#0B0D10] border border-[#232833]">
                  <div className="text-xs font-medium text-slate-300">Poll Options (At least 2):</div>
                  {pollOptionInputs.map((opt, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={opt}
                        onChange={(e) => {
                          const next = [...pollOptionInputs];
                          next[idx] = e.target.value;
                          setPollOptionInputs(next);
                        }}
                        maxLength={80}
                        placeholder={`Option ${idx + 1}`}
                        className="flex-1 px-3 py-1.5 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                      />
                      {pollOptionInputs.length > 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            setPollOptionInputs(pollOptionInputs.filter((_, i) => i !== idx))
                          }
                          className="p-1.5 text-slate-400 hover:text-rose-400"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                  {pollOptionInputs.length < 5 && (
                    <button
                      type="button"
                      onClick={() => setPollOptionInputs([...pollOptionInputs, ''])}
                      className="text-xs text-amber-400 hover:text-amber-300 font-medium pt-1"
                    >
                      + Add Option
                    </button>
                  )}
                </div>
              )}

              {/* Attached Media Preview */}
              {mediaType === 'image' && mediaUrl && (
                <div className="relative rounded-lg overflow-hidden border border-[#232833] bg-[#0B0D10]">
                  <img
                    src={mediaUrl}
                    alt="Attachment preview"
                    className="w-full max-h-56 object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setMediaType('none');
                      setMediaUrl('');
                    }}
                    aria-label="Remove image"
                    className="absolute top-2 right-2 p-1.5 rounded-full bg-black/75 text-white hover:bg-black"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {mediaType === 'video' && mediaUrl && (
                <div className="relative rounded-lg overflow-hidden border border-[#232833] bg-black">
                  <video src={mediaUrl} controls playsInline className="w-full max-h-56" />
                  <button
                    type="button"
                    onClick={() => {
                      setMediaType('none');
                      setMediaUrl('');
                      setPendingVideoFile(null);
                      setMediaPosterUrl('');
                      setVideoDurationSec(undefined);
                    }}
                    aria-label="Remove video"
                    className="absolute top-2 right-2 p-1.5 rounded-full bg-black/75 text-white hover:bg-black"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {mediaType === 'audio' && attachedTrackTitle && (
                <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs">
                  <div className="flex items-center gap-2 text-amber-300 truncate">
                    <Music2 className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      Studio Track: {attachedTrackTitle} · {attachedBpm || studioBpm} BPM
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMediaType('none');
                      setAttachedTrackTitle('');
                    }}
                    aria-label="Remove attached track"
                    className="text-slate-400 hover:text-slate-100"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Composer Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handlePickImage}
                    className="hidden"
                  />
                  <input
                    ref={videoInputRef}
                    type="file"
                    accept="video/*"
                    onChange={handlePickVideo}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    className="px-2.5 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs text-slate-300 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-amber-400" />
                    <span>Photo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => videoInputRef.current?.click()}
                    className="px-2.5 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs text-slate-300 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Video className="w-3.5 h-3.5 text-amber-400" />
                    <span>Video (up to 250 MB)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAttachActiveStudioTrack}
                    className="px-2.5 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs text-slate-300 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Music2 className="w-3.5 h-3.5 text-amber-400" />
                    <span>Studio Track</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAttachPlaylistOpen((prev) => !prev)}
                    className={`px-2.5 py-1.5 rounded-lg border text-xs flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                      attachPlaylistOpen || postFormat === 'playlist'
                        ? 'bg-amber-500/15 border-amber-500/45 text-amber-300 font-medium'
                        : 'bg-[#0B0D10] hover:bg-[#1B2028] border-[#232833] text-slate-300'
                    }`}
                  >
                    <ListMusic className="w-3.5 h-3.5 text-amber-400" />
                    <span>Collab Playlist</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCapCutEditorOpen(true)}
                    className={`px-2.5 py-1.5 rounded-lg border text-xs flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                      composerEditMetaJson
                        ? 'bg-amber-500/20 border-amber-500/50 text-amber-300 font-semibold'
                        : 'bg-[#0B0D10] hover:bg-[#1B2028] border-[#232833] text-slate-200'
                    }`}
                    title="Open CapCut-style editor for Phone, Tablet & Laptop"
                  >
                    <Scissors className="w-3.5 h-3.5 text-amber-400" />
                    <span>CapCut Studio</span>
                  </button>
                  <SoundDeckEmojiPicker
                    align="left"
                    direction="up"
                    buttonLabel="Insert emoji into post"
                    onSelectEmoji={(em) => setPostBody((prev) => `${prev}${em}`)}
                  />
                  <input
                    type="text"
                    value={postTagsInput}
                    onChange={(e) => setPostTagsInput(e.target.value)}
                    placeholder="#tags"
                    className="w-28 px-2.5 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60"
                  />
                </div>

                <button
                  type="button"
                  disabled={publishing || !postBody.trim()}
                  onClick={handlePublishPost}
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{publishing ? 'Publishing...' : 'Publish'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Active Hashtag Filter Banner */}
          {selectedHashtag && (
            <div className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-[#13161B] border border-[#232833] text-xs">
              <span className="text-slate-300">
                Filtering by <strong className="text-amber-400">#{selectedHashtag}</strong>
              </span>
              <button
                type="button"
                onClick={() => setSelectedHashtag(null)}
                className="text-slate-400 hover:text-slate-100"
              >
                Clear filter
              </button>
            </div>
          )}

          {/* Section-Specific Views */}
          {activeSection === 'spaces' ? (
            <SoundDeckStudioSpaces
              user={user}
              onOpenAuth={onOpenAuth}
              initialSpaceId={initialSpaceId}
              onSpacesChange={setStudioSpacesList}
              onShareSpaceQr={(spaceId) =>
                setQrShareState({ isOpen: true, mode: 'space', spaceId })
              }
            />
          ) : activeSection === 'live' ? (
            <SoundDeckLiveBroadcastView
              user={user}
              currentUserName={currentUserName}
              currentUserAvatar={currentUserAvatar}
              wsConnected={webRtcLive.wsConnected}
              liveRooms={webRtcLive.liveRooms}
              localStream={webRtcLive.localStream}
              hostedRoom={webRtcLive.hostedRoom}
              facingMode={webRtcLive.facingMode}
              micEnabled={webRtcLive.micEnabled}
              cameraEnabled={webRtcLive.cameraEnabled}
              isScreenSharing={webRtcLive.isScreenSharing}
              mediaError={webRtcLive.mediaError}
              startingPreview={webRtcLive.startingPreview}
              goingLive={webRtcLive.goingLive}
              watchingRoom={webRtcLive.watchingRoom}
              remoteStream={webRtcLive.remoteStream}
              viewerState={webRtcLive.viewerState}
              floatingReactions={webRtcLive.floatingReactions}
              totalReactionsCount={webRtcLive.totalReactionsCount}
              onStartCameraPreview={webRtcLive.startCameraPreview}
              onStopLocalMediaTracks={webRtcLive.stopLocalMediaTracks}
              onSwitchCameraFacing={webRtcLive.switchCameraFacing}
              onStartScreenShare={webRtcLive.startScreenShare}
              onToggleMic={webRtcLive.toggleMic}
              onToggleCamera={webRtcLive.toggleCamera}
              onGoLive={webRtcLive.goLive}
              onStopBroadcast={() => webRtcLive.stopBroadcast(false)}
              onJoinStream={webRtcLive.joinStream}
              onLeaveStream={webRtcLive.leaveStream}
              onSendLiveReaction={webRtcLive.sendLiveReaction}
              onClearMediaError={webRtcLive.clearMediaError}
              peerId={webRtcLive.peerId}
              projects={projects}
              onAddPlaylistTrack={webRtcLive.addLivePlaylistTrack}
              onTogglePlaylistUpvote={webRtcLive.toggleLivePlaylistUpvote}
              onControlPlaylist={webRtcLive.controlLivePlaylist}
              onAnnounceLiveInFeed={async (title, category) => {
                if (!user?.uid) return;
                await createSoundDeckPost({
                  authorId: user.uid,
                  authorName: currentUserName,
                  authorHandle: currentUserHandle,
                  authorAvatar: currentUserAvatar,
                  authorRole: profile?.role || 'creator',
                  postFormat: 'livestream',
                  spaceChannel: 'feed',
                  title,
                  body: `Live now in SoundDeck Live (${category}). Open the Live section to watch the WebRTC stream and chat in real time.`,
                  mediaType: 'none',
                  hashtags: ['live', category.toLowerCase().replace(/[^a-z0-9]/g, '') || 'stream'],
                });
              }}
              onSupportCreator={onSupportCreator}
              onOpenAuth={onOpenAuth}
            />
          ) : activeSection === 'playlists' ? (
            <div className="space-y-4">
              {/* Collaborative Playlist Creation Studio */}
              <div className="rounded-xl border border-[#232833] bg-[#13161B] p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                      <ListMusic className="w-4 h-4 text-amber-400" />
                      <span>Collaborative Social Playlists</span>
                    </h3>
                    <p className="text-xs text-slate-400">
                      Create shared queues for the community. Anyone signed in can add tracks and upvote tracks to reorder playback in real time.
                    </p>
                  </div>
                  <span className="text-xs font-mono text-amber-400 tabular-nums">
                    {livePlaylists.length} {livePlaylists.length === 1 ? 'playlist' : 'playlists'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <input
                    type="text"
                    value={newPlaylistTitle}
                    onChange={(e) => setNewPlaylistTitle(e.target.value)}
                    maxLength={120}
                    placeholder="Playlist title (e.g. Late Night Afro-House Mix)"
                    className="px-3.5 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                  />
                  <input
                    type="text"
                    value={newPlaylistDesc}
                    onChange={(e) => setNewPlaylistDesc(e.target.value)}
                    maxLength={240}
                    placeholder="Theme or vibe (optional)"
                    className="px-3.5 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={newPlaylistTrackTitle}
                    onChange={(e) => setNewPlaylistTrackTitle(e.target.value)}
                    maxLength={120}
                    placeholder="First seed track (optional)"
                    className="flex-1 min-w-[180px] px-3.5 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                  />
                  <select
                    value={newPlaylistStyleIdx}
                    onChange={(e) => setNewPlaylistStyleIdx(Number(e.target.value))}
                    aria-label="Seed track genre"
                    className="px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                  >
                    {PLAYLIST_GENRE_STYLES.map((item, idx) => (
                      <option key={item.style} value={idx}>
                        {item.genre} ({item.defaultBpm} BPM)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={creatingPlaylist || !newPlaylistTitle.trim()}
                    onClick={() => void handleCreateStandalonePlaylist()}
                    className="min-h-[38px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 text-xs font-bold whitespace-nowrap transition-colors"
                  >
                    {creatingPlaylist ? 'Creating...' : 'Create Shared Queue'}
                  </button>
                </div>
              </div>

              {!user?.uid ? (
                <div className="rounded-xl border border-[#232833] bg-[#13161B] p-8 text-center space-y-3">
                  <ListMusic className="w-8 h-8 text-amber-400 mx-auto" />
                  <p className="text-sm font-semibold text-slate-100">
                    Sign in to browse, upvote, and add tracks to Collaborative Playlists
                  </p>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    Your Google account syncs track upvotes and live playback queues across community posts, playlists, and WebRTC livestreams.
                  </p>
                  <button
                    type="button"
                    onClick={onOpenAuth}
                    className="min-h-[44px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
                  >
                    Sign In with Google
                  </button>
                </div>
              ) : livePlaylists.length === 0 && filteredPosts.length === 0 ? (
                <div className="rounded-xl border border-[#232833] bg-[#13161B] p-8 text-center space-y-2">
                  <ListMusic className="w-8 h-8 text-slate-500 mx-auto" />
                  <p className="text-sm font-medium text-slate-200">
                    No collaborative playlists yet
                  </p>
                  <p className="text-xs text-slate-400">
                    Create a shared queue above or open Live to start a real-time stream queue!
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {livePlaylists.map((playlist) => (
                    <div key={playlist.id} className="space-y-1.5">
                      {playlist.description && (
                        <p className="text-xs text-slate-400 px-1">
                          {playlist.creatorName} · {playlist.description}
                        </p>
                      )}
                      <SoundDeckCollaborativePlaylist
                        mode="firestore"
                        title={playlist.title}
                        playlistId={playlist.id}
                        currentUserId={user?.uid}
                        currentUserName={currentUserName}
                        voterIdentityKey={user?.uid || 'guest'}
                        projects={projects}
                        onRequireAuth={onOpenAuth}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : activeSection === 'videos' ? (
            <SoundDeckLiveReelsTheater
              user={user}
              currentUserName={currentUserName}
              currentUserAvatar={currentUserAvatar}
              posts={allPosts}
              activeTrackTitle={activeTrackTitle}
              studioBpm={studioBpm}
              likedIds={likedIds}
              bookmarkedIds={bookmarkedIds}
              initialViewMode={videosInitialMode}
              onToggleLike={handleToggleLike}
              onToggleRepost={handleToggleRepost}
              onToggleEmojiReaction={handleToggleEmojiReaction}
              onOpenCapCutEditor={() => setCapCutEditorOpen(true)}
              onOpenShare={(post) => setSharingPost(post)}
              onToggleBookmark={handleToggleBookmark}
              onSupportCreator={onSupportCreator}
              onBoostCreator={(post) => setBoostPostTarget(post)}
              onOpenLiveSection={() => setActiveSection('live')}
              liveCount={webRtcLive.liveRooms.length}
              initialWatchPostId={cinemaTargetPostId}
              onClearInitialWatchPost={() => setCinemaTargetPostId(null)}
              onOpenRecorder={(mode) => setRecorderModal({ isOpen: true, mode })}
              onOpenDuet={(post) => {
                if (!user?.uid) {
                  onOpenAuth();
                  return;
                }
                setDuetTargetPost(post);
              }}
              onMinimizeToMiniPlayer={(post) => {
                setMiniPlayerPost(post);
                setActiveSection('feed');
              }}
              onRecordView={(post) => void recordSocialPostView(post.id, post.viewsCount)}
              onCommentAdded={(targetPost, commentText) => {
                if (!user?.uid) return;
                void createSoundDeckNotification({
                  recipientId: targetPost.authorId,
                  actorId: user.uid,
                  actorName: currentUserName,
                  actorHandle: currentUserHandle,
                  actorAvatar: currentUserAvatar,
                  notifType: 'comment',
                  postId: targetPost.id,
                  postTitle: targetPost.title || targetPost.body.slice(0, 80),
                  previewText: commentText.slice(0, 200),
                });
                dispatchMentionNotifications(
                  commentText,
                  targetPost.id,
                  targetPost.title || targetPost.body.slice(0, 80)
                );
              }}
              onPublishPost={async (payload) => {
                if (!user?.uid) {
                  onOpenAuth();
                  return;
                }
                const createdId = await createSoundDeckPost({
                  authorId: user.uid,
                  authorName: currentUserName,
                  authorHandle: currentUserHandle,
                  authorAvatar: currentUserAvatar,
                  authorRole: profile?.role || 'creator',
                  ...payload,
                });
                dispatchMentionNotifications(
                  `${payload.title || ''} ${payload.body}`,
                  createdId,
                  payload.title || payload.body.slice(0, 80)
                );
                showNotice('ok', 'Published to SoundDeck Watch & Reels.');
              }}
              onOpenAuth={onOpenAuth}
            />
          ) : activeSection === 'messages' ? (
            <SoundDeckMessagesView
              currentUserId={user?.uid}
              currentUserName={currentUserName}
              currentUserAvatar={currentUserAvatar}
              creators={creators}
              channelMessages={allChannelMessages}
              dmMessages={dmMessages}
              selectedRoomId={selectedRoomId}
              selectedDmTarget={selectedDmTarget}
              onSelectChannel={(roomId) => {
                setSelectedDmTarget(null);
                setSelectedRoomId(roomId);
              }}
              onSelectDm={(target) => setSelectedDmTarget(target)}
              onSendMessage={async (payload) => {
                if (!user?.uid) {
                  onOpenAuth();
                  return;
                }
                await sendSoundDeckMessage({
                  ...payload,
                  senderId: user.uid,
                  senderName: currentUserName,
                  senderAvatar: currentUserAvatar,
                });
              }}
              onDeleteMessage={async (messageId) => {
                await deleteSoundDeckMessage(messageId);
              }}
              onStartCall={onStartCall}
              onRequireAuth={onOpenAuth}
            />
          ) : activeSection === 'notifications' ? (
            <SoundDeckNotificationsView
              currentUserId={user?.uid}
              notifications={mergedNotifications}
              myFollowingSet={myFollowingSet}
              onMarkRead={handleMarkNotificationRead}
              onMarkAllRead={handleMarkAllNotificationsRead}
              onToggleFollow={handleToggleFollow}
              onOpenPost={(postId) => {
                setHighlightedPostId(postId);
                setActiveSection('feed');
              }}
              onMessageActor={handleOpenDmWithPerson}
              onRequireAuth={onOpenAuth}
            />
          ) : activeSection === 'people' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-sm font-semibold text-slate-100">
                  People &amp; Creators on SoundDeck ({filteredPeople.length})
                </h3>
                <span className="text-xs text-slate-400 tabular-nums">
                  {myFollowingSet.size} connected
                </span>
              </div>

              {filteredPeople.length === 0 ? (
                <div className="rounded-xl border border-[#232833] bg-[#13161B] p-8 text-center text-xs text-slate-400">
                  No creators match your search yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {filteredPeople.map((person) => {
                    const isConnected = myFollowingSet.has(person.uid);
                    return (
                      <div
                        key={person.uid}
                        className="rounded-xl border border-[#232833] bg-[#13161B] p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-11 h-11 rounded-full bg-[#0B0D10] border border-[#2C3342] overflow-hidden flex items-center justify-center text-sm font-semibold text-amber-300 shrink-0">
                            {person.avatarUrl ? (
                              <img
                                src={person.avatarUrl}
                                alt={person.displayName}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              person.displayName.slice(0, 1).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-100 truncate">
                              {person.displayName}
                            </div>
                            <div className="text-xs text-slate-400 truncate">
                              {person.handle} · <span className="capitalize">{person.role}</span>
                            </div>
                            {person.bio && (
                              <p className="text-xs text-slate-400 mt-1 line-clamp-2">
                                {person.bio}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#232833]">
                          <button
                            type="button"
                            onClick={() => handleToggleFollow(person.uid, person.displayName)}
                            className={`flex-1 min-w-[96px] px-3 py-1.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                              isConnected
                                ? 'bg-[#1B2028] text-slate-200 border border-[#2C3342]'
                                : 'bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold'
                            }`}
                          >
                            {isConnected ? (
                              <>
                                <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                                <span>Connected</span>
                              </>
                            ) : (
                              <>
                                <UserPlus className="w-3.5 h-3.5" />
                                <span>Connect</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (!user?.uid) {
                                onOpenAuth();
                                return;
                              }
                              handleOpenDmWithPerson(person.uid, person.displayName);
                            }}
                            aria-label={`Message ${person.displayName}`}
                            className="px-2.5 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs text-slate-300 flex items-center gap-1"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            <span>Chat</span>
                          </button>
                          {onStartCall && person.uid !== user?.uid && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  if (!user?.uid) {
                                    onOpenAuth();
                                    return;
                                  }
                                  onStartCall(
                                    {
                                      uid: person.uid,
                                      name: person.displayName,
                                      handle: person.handle,
                                      avatar: person.avatarUrl,
                                    },
                                    'audio'
                                  );
                                }}
                                aria-label={`Audio call ${person.displayName}`}
                                title={`Audio Call ${person.displayName}`}
                                className="p-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 transition-colors"
                              >
                                <Phone className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (!user?.uid) {
                                    onOpenAuth();
                                    return;
                                  }
                                  onStartCall(
                                    {
                                      uid: person.uid,
                                      name: person.displayName,
                                      handle: person.handle,
                                      avatar: person.avatarUrl,
                                    },
                                    'video'
                                  );
                                }}
                                aria-label={`Video call ${person.displayName}`}
                                title={`Video Call ${person.displayName}`}
                                className="p-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 transition-colors"
                              >
                                <Video className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          {onSupportCreator && (
                            <button
                              type="button"
                              onClick={() => onSupportCreator(person.displayName)}
                              aria-label={`Support ${person.displayName}`}
                              className="p-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-amber-300"
                            >
                              <CupSoda className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Segmented Filter Bar on Home Feed */}
              {activeSection === 'feed' && (
                <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#13161B] border border-[#232833] overflow-x-auto">
                  {(
                    [
                      { id: 'all', label: 'For You' },
                      { id: 'my_profile', label: 'My Profile & Pinned' },
                      { id: 'following', label: 'Following' },
                      { id: 'photos', label: 'Photos & Pins' },
                      { id: 'blogs', label: 'Blogs & News' },
                      { id: 'saved', label: 'Saved' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFeedFilter(tab.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        feedFilter === tab.id
                          ? 'bg-amber-500 text-slate-950 font-semibold'
                          : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Instagram & Twitter-Style Profile Header for "My Profile & Pinned" */}
              {activeSection === 'feed' && feedFilter === 'my_profile' && (
                <div className="rounded-xl border border-amber-500/40 bg-[#13161B] p-4 sm:p-5 space-y-3.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-14 h-14 rounded-full bg-[#0B0D10] border-2 border-amber-500/50 overflow-hidden flex items-center justify-center text-lg font-bold text-amber-300 shrink-0">
                        {currentUserAvatar ? (
                          <img
                            src={currentUserAvatar}
                            alt={currentUserName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          currentUserName.slice(0, 1).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-base font-bold text-slate-100 truncate">{currentUserName}</h3>
                          <span className="text-xs text-amber-400 font-mono font-medium">{currentUserHandle}</span>
                        </div>
                        <p className="text-xs text-slate-400 capitalize">
                          {profile?.role || 'Creator'} · SoundDeck Studio
                        </p>
                        {profile?.bio && (
                          <p className="text-xs text-slate-300 mt-1 line-clamp-2">{profile.bio}</p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={onOpenAuth}
                        className="px-3.5 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-200 transition-colors"
                      >
                        Edit Profile
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 text-xs text-slate-400 pt-2 border-t border-[#232833] tabular-nums flex-wrap">
                    <span>
                      <strong className="text-slate-100">{myPostsCount}</strong> Posts
                    </span>
                    <span>·</span>
                    <span className="text-amber-400 flex items-center gap-1 font-medium">
                      <Pin className="w-3 h-3 fill-current" />
                      <strong className="text-amber-300">{myPinnedPostsCount}</strong> Pinned to Profile
                    </span>
                    <span>·</span>
                    <span>
                      <strong className="text-slate-100">{myFollowersCount}</strong> Followers
                    </span>
                    <span>·</span>
                    <span>
                      <strong className="text-slate-100">{myFollowingSet.size}</strong> Following
                    </span>
                  </div>

                  {myPinnedPostsCount === 0 && (
                    <div className="rounded-lg bg-[#0B0D10] border border-[#232833] p-3 text-xs text-slate-400 flex items-start gap-2">
                      <Pin className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <p>
                        You haven't pinned any posts yet. Tap <strong>Pin</strong> on any of your posts below to keep your most important track drops, announcements, or videos anchored at the top of your profile.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {highlightedPostId && (
                <div className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-[#13161B] border border-amber-500/40 text-xs">
                  <span className="text-slate-300">Showing highlighted shared post</span>
                  <button
                    type="button"
                    onClick={() => setHighlightedPostId(null)}
                    className="text-amber-400 hover:text-amber-300 font-medium"
                  >
                    Show all posts
                  </button>
                </div>
              )}

              {/* Feed Cards (2-column grid for Boards & Pins, single-column stream otherwise) */}
              {filteredPosts.length === 0 ? (
                <div className="rounded-xl border border-[#232833] bg-[#13161B] p-8 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-200">
                    Nothing here yet for this filter
                  </p>
                  <p className="text-xs text-slate-400">
                    Publish a post above, clear your search filter, or explore another SoundDeck Social space.
                  </p>
                </div>
              ) : (
                <div
                  className={
                    activeSection === 'boards'
                      ? 'grid grid-cols-1 sm:grid-cols-2 gap-4'
                      : 'space-y-4'
                  }
                >
                  {filteredPosts.map((post) => (
                    <SoundDeckFeedCard
                      key={post.id}
                      post={post}
                      currentUserId={user?.uid}
                      currentUserName={currentUserName}
                      currentUserAvatar={currentUserAvatar}
                      isLiked={Boolean(likedIds[post.id])}
                      isReposted={Boolean(repostedIds[post.id])}
                      isBookmarked={Boolean(bookmarkedIds[post.id])}
                      isFollowingAuthor={myFollowingSet.has(post.authorId)}
                      highlighted={highlightedPostId === post.id}
                      onToggleLike={handleToggleLike}
                      onToggleRepost={handleToggleRepost}
                      onToggleEmojiReaction={handleToggleEmojiReaction}
                      onOpenShare={(targetPost) => setSharingPost(targetPost)}
                      onToggleBookmark={handleToggleBookmark}
                      onToggleFollow={handleToggleFollow}
                      onMessageAuthor={handleOpenDmWithPerson}
                      onDeletePost={async (postId) => {
                        await deleteSoundDeckPost(postId);
                        showNotice('ok', 'Post deleted.');
                      }}
                      onSupportCreator={onSupportCreator}
                      onBoostCreator={(post) => setBoostPostTarget(post)}
                      onSelectHashtag={(tag) => setSelectedHashtag(tag)}
                      onRequireAuth={onOpenAuth}
                      compactPin={activeSection === 'boards'}
                      projects={projects}
                      onTogglePin={handleTogglePin}
                      onOpenCinema={(targetPost) => {
                        setCinemaTargetPostId(targetPost.id);
                        setActiveSection('videos');
                      }}
                      onOpenDuet={(targetPost) => {
                        if (!user?.uid) {
                          onOpenAuth();
                          return;
                        }
                        setDuetTargetPost(targetPost);
                      }}
                      onRecordView={(targetPost) =>
                        void recordSocialPostView(targetPost.id, targetPost.viewsCount)
                      }
                      onCommentAdded={(targetPost, commentText) => {
                        if (!user?.uid) return;
                        void createSoundDeckNotification({
                          recipientId: targetPost.authorId,
                          actorId: user.uid,
                          actorName: currentUserName,
                          actorHandle: currentUserHandle,
                          actorAvatar: currentUserAvatar,
                          notifType: 'comment',
                          postId: targetPost.id,
                          postTitle: targetPost.title || targetPost.body.slice(0, 80),
                          previewText: commentText.slice(0, 200),
                        });
                        dispatchMentionNotifications(
                          commentText,
                          targetPost.id,
                          targetPost.title || targetPost.body.slice(0, 80)
                        );
                      }}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </section>

        {/* Right Instagram Discovery & Utility Sidebar */}
        {!hideRightSidebar && (
          <aside className="lg:col-span-3 lg:sticky lg:top-4 space-y-4">
            {/* Suggested Creators for You (Instagram Right Rail Signature) */}
            <div className="rounded-xl border border-[#232833] bg-[#13161B] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-200">Suggested Creators</h3>
                <button
                  type="button"
                  onClick={() => setActiveSection('people')}
                  className="text-[11px] font-semibold text-amber-400 hover:text-amber-300"
                >
                  See All
                </button>
              </div>

              <div className="space-y-2.5">
                {peopleDirectory.slice(0, 5).map((person) => {
                  const isConnected = myFollowingSet.has(person.uid);
                  return (
                    <div key={person.uid} className="flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="p-[1.5px] rounded-full bg-gradient-to-tr from-amber-500 to-rose-500 shrink-0">
                          <div className="w-8 h-8 rounded-full bg-[#0B0D10] overflow-hidden flex items-center justify-center text-xs font-semibold text-amber-300">
                            {person.avatarUrl ? (
                              <img
                                src={person.avatarUrl}
                                alt={person.displayName}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              person.displayName.slice(0, 1).toUpperCase()
                            )}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-100 truncate">
                            {person.displayName}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {person.handle}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleToggleFollow(person.uid, person.displayName)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 transition-colors ${
                          isConnected
                            ? 'bg-[#1B2028] text-slate-300 border border-[#2C3342]'
                            : 'text-amber-400 hover:text-amber-300'
                        }`}
                      >
                        {isConnected ? 'Following' : 'Follow'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Live Community Rooms */}
            <div className="rounded-xl border border-[#232833] bg-[#13161B] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5 text-amber-400" />
                  <span>Live Channels &amp; Rooms</span>
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDmTarget(null);
                    setActiveSection('messages');
                  }}
                  className="text-[11px] text-amber-400 hover:text-amber-300"
                >
                  Open Chat
                </button>
              </div>
              <div className="space-y-2">
                {COMMUNITY_CHAT_ROOMS.slice(0, 4).map((room) => (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => {
                      setSelectedDmTarget(null);
                      setSelectedRoomId(room.id);
                      setActiveSection('messages');
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] transition-colors space-y-0.5"
                  >
                    <div className="flex items-center justify-between text-xs font-medium text-slate-100">
                      <span>#{room.name}</span>
                      <span className="text-[11px] text-slate-400">{room.category}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 truncate">{room.topic}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* AI-Powered Trending Topics, Genres & Community Discussions */}
            <SoundDeckTrendingSidebar
              posts={allPosts}
              chatMessages={allChannelMessages}
              liveRooms={webRtcLive.liveRooms}
              selectedHashtag={selectedHashtag}
              localTrendingTags={trendingTags}
              onSelectHashtag={setSelectedHashtag}
              onOpenChatRoom={(roomId) => {
                setSelectedDmTarget(null);
                setSelectedRoomId(roomId);
                setActiveSection('messages');
              }}
            />
          </aside>
        )}
      </div>

      {sharingPost && (
        <SoundDeckShareModal
          post={sharingPost}
          currentUserId={user?.uid}
          people={peopleDirectory}
          onClose={() => setSharingPost(null)}
          onShareToFeed={handleShareToFeed}
          onShareToChatTarget={handleShareToChatTarget}
          onRecordShareLink={handleRecordShareLink}
          onRequireAuth={onOpenAuth}
        />
      )}

      <SoundDeckPostRemoverModal
        isOpen={removerModalOpen}
        onClose={() => setRemoverModalOpen(false)}
        posts={allPosts}
        currentUserId={user?.uid}
        hasHiddenPosts={removedPostIds.size > 0}
        onPostsRemoved={(ids) => {
          setRemovedPostIds((prev) => {
            const next = new Set(prev);
            ids.forEach((id) => next.add(id));
            return next;
          });
          showNotice('ok', `Removed ${ids.length} item(s) from feed.`);
        }}
        onRestoreAllHidden={() => {
          const allSeedIds = SEED_SOCIAL_POSTS.map((p) => p.id);
          allSeedIds.forEach((id) => restoreSoundDeckPostLocally(id));
          saveLocalRemovedPostIds([]);
          try {
            window.localStorage.removeItem('sounddeck_removed_post_ids');
          } catch {}
          setRemovedPostIds(new Set());
          showNotice('ok', 'Restored previously dismissed feed items.');
        }}
      />

      <SoundDeckQrShareModal
        isOpen={qrShareState.isOpen}
        onClose={() => setQrShareState((prev) => ({ ...prev, isOpen: false }))}
        userId={user?.uid}
        userName={currentUserName}
        userHandle={currentUserHandle}
        spaces={studioSpacesList}
        initialMode={qrShareState.mode}
        initialSpaceId={qrShareState.spaceId}
      />

      <SoundDeckCapCutEditorModal
        isOpen={capCutEditorOpen}
        onClose={() => setCapCutEditorOpen(false)}
        initialMediaType={mediaType}
        initialMediaUrl={mediaUrl}
        initialTitle={postTitle}
        initialBody={postBody}
        onApplyEdit={(result) => {
          setPostTitle(result.title);
          setPostBody(result.body);
          setMediaType(result.mediaType);
          setMediaUrl(result.mediaUrl || '');
          setPostFormat(result.postFormatSuggestion);
          setComposerEditMetaJson(result.editMetaJson);
          if (activeSection === 'videos') {
            setActiveSection('feed');
          }
          showNotice('ok', 'CapCut studio edits applied to post draft — tap Publish when ready.');
        }}
      />

      <SoundDeckCreatorBoostModal
        isOpen={Boolean(boostPostTarget)}
        post={boostPostTarget}
        currentUserId={user?.uid}
        currentUserName={currentUserName}
        onClose={() => setBoostPostTarget(null)}
        onSuccessBoost={(amt, name) =>
          showNotice('ok', `Successfully sent ${amt} KES Creator Boost tip to @${name} via M-Pesa!`)
        }
      />

      <SoundDeckVideoRecorderModal
        isOpen={recorderModal.isOpen}
        initialMode={recorderModal.mode}
        onClose={() => setRecorderModal((prev) => ({ ...prev, isOpen: false }))}
        onUseRecording={async (result) => {
          setRecorderModal((prev) => ({ ...prev, isOpen: false }));
          setPendingVideoFile(result.blob);
          setMediaType('video');
          setMediaUrl(result.previewUrl);
          setVideoDurationSec(result.durationSec);
          setPostFormat(result.mode === 'short_9_16' ? 'reel' : 'video');
          const probe = await extractVideoDurationAndPoster(result.blob);
          if (probe.posterDataUrl) setMediaPosterUrl(probe.posterDataUrl);
          if (result.openInCapCut) {
            setCapCutEditorOpen(true);
          } else {
            setActiveSection('feed');
            showNotice('ok', 'Recording loaded into Composer! Add title & tap Publish.');
          }
        }}
      />

      <SoundDeckDuetModal
        isOpen={Boolean(duetTargetPost)}
        sourcePost={duetTargetPost}
        onClose={() => setDuetTargetPost(null)}
        onPublishDuet={async ({ sourcePost, recordedBlob, durationSec, caption }) => {
          if (!user?.uid) {
            onOpenAuth();
            return;
          }
          const idToken = await user.getIdToken();
          const uploaded = await uploadSocialMediaFile(recordedBlob, idToken);
          const probe = await extractVideoDurationAndPoster(recordedBlob);
          const duetVideoMeta = serializeVideoMeta({
            kind: 'duet',
            category: 'Youth Talent',
            durationSec: probe.durationSec || durationSec,
            duetOfPostId: sourcePost.id,
            duetOfAuthorName: sourcePost.authorName,
            duetOfTitle: sourcePost.title || sourcePost.body.slice(0, 80),
            duetOfMediaUrl: sourcePost.mediaUrl || sourcePost.mediaPosterUrl,
            duetOfMediaType: sourcePost.mediaType === 'none' ? undefined : sourcePost.mediaType,
          });
          await createSoundDeckPost({
            authorId: user.uid,
            authorName: currentUserName,
            authorHandle: currentUserHandle,
            authorAvatar: currentUserAvatar,
            authorRole: profile?.role || 'creator',
            postFormat: 'video',
            spaceChannel: 'videos',
            title: `Duet Remix with ${sourcePost.authorName}`,
            body: caption,
            mediaType: 'video',
            mediaUrl: uploaded.url,
            mediaPosterUrl: probe.posterDataUrl,
            videoMetaJson: duetVideoMeta,
            hashtags: ['duet', 'remix', 'GlobalBeats'],
          });
          void createSoundDeckNotification({
            recipientId: sourcePost.authorId,
            actorId: user.uid,
            actorName: currentUserName,
            actorHandle: currentUserHandle,
            actorAvatar: currentUserAvatar,
            notifType: 'duet',
            postId: sourcePost.id,
            postTitle: sourcePost.title || sourcePost.body.slice(0, 80),
            previewText: caption.slice(0, 180),
          });
          showNotice('ok', `Published Split-Screen Duet with ${sourcePost.authorName}!`);
        }}
      />

      <SoundDeckMiniPlayerDock
        post={miniPlayerPost}
        onExpandToCinema={(post) => {
          setCinemaTargetPostId(post.id);
          setMiniPlayerPost(null);
          setActiveSection('videos');
        }}
        onClose={() => setMiniPlayerPost(null)}
      />
    </div>
  );
}
