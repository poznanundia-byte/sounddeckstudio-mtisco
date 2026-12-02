import { STUDIO_IMAGES } from '../../assets/studioAssets';
import type {
  SoundDeckPostFormat,
  SoundDeckSocialPost,
  SoundDeckSocialComment,
  SoundDeckSocialStory,
  SoundDeckSocialMessage,
} from '../../services/sounddeckSocial';

export type SocialSectionId =
  | 'feed'
  | 'notifications'
  | 'spaces'
  | 'stories'
  | 'live'
  | 'videos'
  | 'playlists'
  | 'threads'
  | 'communities'
  | 'boards'
  | 'messages'
  | 'people';

export interface SocialSectionNav {
  id: SocialSectionId;
  label: string;
  subtitle: string;
}

export const SOCIAL_SECTIONS: SocialSectionNav[] = [
  { id: 'feed', label: 'Home Feed', subtitle: 'Global youth stories, long videos & updates' },
  { id: 'notifications', label: 'Activity & Alerts', subtitle: 'Follows, comments, likes & this week/month' },
  { id: 'videos', label: 'Watch & Reels', subtitle: 'Long YouTube-style videos, chapters & reels' },
  { id: 'spaces', label: 'Studio Spaces', subtitle: 'Live audio chat rooms for jamming & voice collab' },
  { id: 'stories', label: '24h Statuses', subtitle: 'Disappearing moments & quick stories' },
  { id: 'live', label: 'Live', subtitle: 'WebRTC live broadcasts & chat' },
  { id: 'playlists', label: 'Collab Playlists', subtitle: 'Shared music queues ranked by upvotes' },
  { id: 'threads', label: 'Threads & News', subtitle: 'Microblogs, opinions & public discussions' },
  { id: 'communities', label: 'Communities & Q&A', subtitle: 'Tech, gaming, music, startups & forums' },
  { id: 'boards', label: 'Boards & Inspiration', subtitle: 'Visual moodboards, travel & design' },
  { id: 'messages', label: 'Live Chat & DMs', subtitle: 'Google-synced real-time chat rooms' },
  { id: 'people', label: 'People & Network', subtitle: 'Connect & chat with online creators' },
];

export interface SocialFormatOption {
  id: SoundDeckPostFormat;
  label: string;
  spaceChannel: string;
  hint: string;
}

export const SOCIAL_FORMAT_OPTIONS: SocialFormatOption[] = [
  { id: 'post', label: 'Post', spaceChannel: 'feed', hint: 'Share thoughts, life updates, tech or media' },
  { id: 'photo', label: 'Photo', spaceChannel: 'feed', hint: 'Share photography, travel shots, or snapshots' },
  { id: 'video', label: 'Video', spaceChannel: 'videos', hint: 'Publish videos, tutorials, or showcases' },
  { id: 'reel', label: 'Short Reel', spaceChannel: 'videos', hint: 'Vertical short-form clip or beat preview' },
  { id: 'livestream', label: 'Livestream', spaceChannel: 'videos', hint: 'Host a live interactive room or Q&A stream' },
  { id: 'playlist', label: 'Collab Playlist', spaceChannel: 'playlists', hint: 'Launch a collaborative track queue ranked by listener upvotes' },
  { id: 'thread', label: 'Thread', spaceChannel: 'threads', hint: 'Fast text thoughts, essays & open updates' },
  { id: 'news', label: 'News Drop', spaceChannel: 'threads', hint: 'Industry bulletins & announcements' },
  { id: 'discussion', label: 'Community', spaceChannel: 'communities', hint: 'Start a vibrant discussion topic' },
  { id: 'question', label: 'Q&A', spaceChannel: 'communities', hint: 'Ask the community for expert answers' },
  { id: 'pin', label: 'Visual Pin', spaceChannel: 'boards', hint: 'Pin moodboard and aesthetic inspiration' },
  { id: 'pro', label: 'Pro Network', spaceChannel: 'boards', hint: 'Post collabs, gigs, or career opportunities' },
  { id: 'blog', label: 'Blog Article', spaceChannel: 'feed', hint: 'Write long-form essays or tour diaries' },
  { id: 'poll', label: 'Poll', spaceChannel: 'feed', hint: 'Create an interactive community vote or poll' },
];

export interface CommunityChatRoom {
  id: string;
  name: string;
  topic: string;
  category: 'General' | 'Tech' | 'Gaming' | 'Startups' | 'Live' | 'Q&A';
}

export const COMMUNITY_CHAT_ROOMS: CommunityChatRoom[] = [
  { id: 'room_general_lounge', name: 'general-lounge', topic: 'Connect, drop daily statuses, and chat about anything', category: 'General' },
  { id: 'room_tech_and_ai', name: 'tech-and-ai', topic: 'Software engineering, AI models, gadgets, and tech news', category: 'Tech' },
  { id: 'room_gaming_leisure', name: 'gaming-and-leisure', topic: 'Gaming streams, esports, weekend hobbies, and fun', category: 'Gaming' },
  { id: 'room_startups_collab', name: 'startups-and-collabs', topic: 'Entrepreneurship, project feedback, and remote partnerships', category: 'Startups' },
  { id: 'room_video_and_streams', name: 'video-and-streams', topic: 'Watch parties, livestream links & interactive rooms', category: 'Live' },
  { id: 'room_qa_help_desk', name: 'qa-help-desk', topic: 'Ask technical or creative questions, get best answers', category: 'Q&A' },
];

export const FORMAT_LABELS: Record<SoundDeckPostFormat, string> = {
  post: 'Post',
  photo: 'Photo',
  video: 'Video',
  reel: 'Short Reel',
  livestream: 'Livestream',
  playlist: 'Collab Playlist',
  thread: 'Thread',
  news: 'News',
  discussion: 'Discussion',
  pin: 'Visual Pin',
  pro: 'Pro Network',
  question: 'Q&A',
  blog: 'Blog',
  poll: 'Poll',
};

export function formatRelativeTime(ms: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(ms).toLocaleDateString();
}

export function formatStoryTimeRemaining(expiresAtMs: number, nowMs = Date.now()): string {
  const remainingMs = expiresAtMs - nowMs;
  if (remainingMs <= 0) return 'Expired';
  const remainingMin = Math.floor(remainingMs / 60000);
  if (remainingMin < 1) return '<1m left';
  if (remainingMin < 60) return `${remainingMin}m left`;
  const remainingHours = Math.ceil(remainingMin / 60);
  return `${Math.min(24, remainingHours)}h left`;
}

export function getSeenStoryIdsStorageKey(uid?: string): string {
  return `sounddeck_social_seen_stories_${uid || 'guest'}`;
}

export function readSeenStoryIdsMap(uid?: string): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(getSeenStoryIdsStorageKey(uid));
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

export function writeSeenStoryIdsMap(uid: string | undefined, next: Record<string, boolean>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getSeenStoryIdsStorageKey(uid), JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export const SEED_SOCIAL_STORIES: SoundDeckSocialStory[] = [
  {
    id: 'seed_story_1',
    authorId: 'seed_creator_amara',
    authorName: 'Amara Beats',
    authorAvatar: undefined,
    caption: 'Late night 112 BPM Afro-house pocket in Studio B — dropping the reel in 10 mins.',
    mediaType: 'image',
    mediaUrl: STUDIO_IMAGES.coverAfro,
    bgTheme: 'amber',
    expiresAtMs: Date.now() + 20 * 60 * 60 * 1000,
    createdAtMs: Date.now() - 25 * 60 * 1000,
  },
  {
    id: 'seed_story_2',
    authorId: 'seed_creator_kofi',
    authorName: 'Kofi Synth',
    caption: 'Going live for a vocal chain & synth bass livestream Q&A tonight at 9 PM.',
    mediaType: 'audio',
    bgTheme: 'cobalt',
    expiresAtMs: Date.now() + 18 * 60 * 60 * 1000,
    createdAtMs: Date.now() - 70 * 60 * 1000,
  },
  {
    id: 'seed_story_3',
    authorId: 'seed_creator_zuri',
    authorName: 'DJ Zuri',
    caption: 'Club test run — dual deck vinyl warm-up before the weekend stream.',
    mediaType: 'image',
    mediaUrl: STUDIO_IMAGES.socialVerticalReel,
    bgTheme: 'rose',
    expiresAtMs: Date.now() + 15 * 60 * 60 * 1000,
    createdAtMs: Date.now() - 2 * 60 * 60 * 1000,
  },
  {
    id: 'seed_story_4',
    authorId: 'seed_creator_elena',
    authorName: 'Elena Rostova',
    authorAvatar: undefined,
    caption: 'Testing the new autonomous drone camera setup during morning golden hour in Cape Town.',
    mediaType: 'image',
    mediaUrl: STUDIO_IMAGES.socialInspirationBoard,
    bgTheme: 'emerald',
    expiresAtMs: Date.now() + 22 * 60 * 60 * 1000,
    createdAtMs: Date.now() - 10 * 60 * 1000,
  },
];

export const SEED_SOCIAL_POSTS: SoundDeckSocialPost[] = [
  {
    id: 'seed_long_youth_doc',
    authorId: 'seed_creator_amara',
    authorName: 'Amara Beats',
    authorHandle: '@amarabeats',
    authorRole: 'artist',
    postFormat: 'video',
    spaceChannel: 'videos',
    title: 'Full Episode (26:15): From Bedroom Laptop to Global Stage — Youth Creators Building Without Gatekeepers',
    body: 'Full 26-minute documentary & walkthrough showing how young creators across Nairobi, Lagos, London, and Sao Paulo record vocals, code indie apps, shoot short films, and reach listeners worldwide using browser studios.',
    mediaType: 'image',
    mediaUrl: STUDIO_IMAGES.socialLivestream,
    mediaPosterUrl: STUDIO_IMAGES.socialLivestream,
    trackTitle: 'Global Youth Documentary Session',
    bpm: 112,
    videoMetaJson: JSON.stringify({
      kind: 'long',
      category: 'Documentaries',
      durationSec: 1575,
      challengeTag: 'YouthVoices2026',
      chapters: [
        { timeSec: 0, label: 'Opening Statement: Why Youth Voices Matter' },
        { timeSec: 252, label: 'Nairobi Bedroom Studio Walkthrough' },
        { timeSec: 640, label: 'Recording Crisp Vocals Without a Booth' },
        { timeSec: 1085, label: 'Publishing Globally & Monetizing Attention' },
        { timeSec: 1390, label: 'Open Call for Next Episode Creators' },
      ],
    }),
    viewsCount: 48290,
    hashtags: ['YouthVoices2026', 'documentary', 'creatorstudio'],
    likesCount: 412,
    repostsCount: 89,
    commentsCount: 2,
    sharesCount: 64,
    isPublic: true,
    createdAtMs: Date.now() - 6 * 60 * 1000,
    updatedAtMs: Date.now() - 6 * 60 * 1000,
  },
  {
    id: 'seed_long_masterclass',
    authorId: 'seed_creator_elena',
    authorName: 'Elena Rostova',
    authorHandle: '@elenatech',
    authorRole: 'creator',
    postFormat: 'video',
    spaceChannel: 'videos',
    title: '41-Min Complete Guide: Building & Shipping Your First Full-Stack Creative App + Sound Engine',
    body: 'Grab tea or coffee and code along for the entire 41-minute deep dive. Covers architecture, low-latency browser media, UI polish, and launching to your community in one weekend.',
    mediaType: 'image',
    mediaUrl: STUDIO_IMAGES.socialInspirationBoard,
    mediaPosterUrl: STUDIO_IMAGES.socialInspirationBoard,
    videoMetaJson: JSON.stringify({
      kind: 'long',
      category: 'Tutorials',
      durationSec: 2465,
      challengeTag: 'BuildInPublic',
      chapters: [
        { timeSec: 0, label: 'Project Setup & Core Idea' },
        { timeSec: 420, label: 'Realtime Data & Streaming Media' },
        { timeSec: 1210, label: 'Designing Zero-Clutter Studio UI' },
        { timeSec: 1945, label: 'Shipping & Testing on Mobile' },
      ],
    }),
    viewsCount: 31840,
    hashtags: ['BuildInPublic', 'tutorials', 'youthcreators'],
    likesCount: 295,
    repostsCount: 63,
    commentsCount: 2,
    sharesCount: 51,
    isPublic: true,
    createdAtMs: Date.now() - 9 * 60 * 1000,
    updatedAtMs: Date.now() - 9 * 60 * 1000,
  },
  {
    id: 'seed_long_talent_podcast',
    authorId: 'seed_creator_kofi',
    authorName: 'Kofi Synth',
    authorHandle: '@kofisynth',
    authorRole: 'creator',
    postFormat: 'video',
    spaceChannel: 'videos',
    title: '14:28 Creator Roundtable: Finding Your Unique Sound, Fighting Burnout & Collaborating Worldwide',
    body: 'Episode 14 of the Open Desk Podcast — four young producers and visual storytellers share real numbers, creative habits, and unfiltered Q&A.',
    mediaType: 'image',
    mediaUrl: STUDIO_IMAGES.coverAfro,
    mediaPosterUrl: STUDIO_IMAGES.coverAfro,
    bpm: 116,
    videoMetaJson: JSON.stringify({
      kind: 'long',
      category: 'Podcasts',
      durationSec: 868,
      challengeTag: 'CampusCreators',
      chapters: [
        { timeSec: 0, label: 'Meet the 4 Creators' },
        { timeSec: 195, label: 'Overcoming Fear of Publishing' },
        { timeSec: 530, label: 'How Duets & Collabs Multiply Reach' },
      ],
    }),
    viewsCount: 19420,
    hashtags: ['CampusCreators', 'podcast', 'GlobalBeats'],
    likesCount: 184,
    repostsCount: 41,
    commentsCount: 1,
    sharesCount: 28,
    isPublic: true,
    createdAtMs: Date.now() - 11 * 60 * 1000,
    updatedAtMs: Date.now() - 11 * 60 * 1000,
  },
  {
    id: 'seed_post_tech',
    authorId: 'seed_creator_elena',
    authorName: 'Elena Rostova',
    authorHandle: '@elenatech',
    authorRole: 'creator',
    postFormat: 'thread',
    spaceChannel: 'threads',
    title: 'The Future of Distributed Cloud Architectures in 2026',
    body: 'Edge computing combined with instant scale-to-zero serverless backends has completely transformed how real-time apps are deployed. What stack are you relying on for your next product launch?',
    mediaType: 'none',
    hashtags: ['tech', 'cloud', 'engineering'],
    likesCount: 88,
    repostsCount: 24,
    commentsCount: 3,
    sharesCount: 19,
    isPublic: true,
    createdAtMs: Date.now() - 12 * 60 * 1000,
    updatedAtMs: Date.now() - 12 * 60 * 1000,
  },
  {
    id: 'seed_post_livestream',
    authorId: 'seed_creator_amara',
    authorName: 'Amara Beats',
    authorHandle: '@amarabeats',
    authorRole: 'artist',
    postFormat: 'livestream',
    spaceChannel: 'videos',
    title: 'Live Studio Session: Building an Afrobeat + Synth Hook From Scratch',
    body: 'Streaming live from the desk with open mic feedback and beat swaps. Drop your BPM requests in the replies or hop into #video-and-streams to join.',
    mediaType: 'image',
    mediaUrl: STUDIO_IMAGES.socialLivestream,
    mediaPosterUrl: STUDIO_IMAGES.socialLivestream,
    trackTitle: 'Midnight Amber Pocket',
    bpm: 112,
    hashtags: ['livestream', 'afrobeat', 'studio'],
    likesCount: 42,
    repostsCount: 9,
    commentsCount: 2,
    sharesCount: 7,
    isPublic: true,
    createdAtMs: Date.now() - 18 * 60 * 1000,
    updatedAtMs: Date.now() - 18 * 60 * 1000,
  },
  {
    id: 'seed_post_reel',
    authorId: 'seed_creator_zuri',
    authorName: 'DJ Zuri',
    authorHandle: '@djzuri',
    authorRole: 'dj',
    postFormat: 'reel',
    spaceChannel: 'videos',
    title: '60-Second Analog Synth & Turntable Transition Clip',
    body: 'Quick club room reel layering a live vocal chop over a rolling 124 BPM house bassline. Press Play below to audition the groove audio live.',
    mediaType: 'audio',
    mediaPosterUrl: STUDIO_IMAGES.socialVerticalReel,
    trackTitle: 'Velvet Basement Cut',
    bpm: 124,
    hashtags: ['reels', 'djset', 'house'],
    likesCount: 31,
    repostsCount: 5,
    commentsCount: 1,
    sharesCount: 4,
    isPublic: true,
    createdAtMs: Date.now() - 55 * 60 * 1000,
    updatedAtMs: Date.now() - 55 * 60 * 1000,
  },
  {
    id: 'seed_post_thread',
    authorId: 'seed_creator_kofi',
    authorName: 'Kofi Synth',
    authorHandle: '@kofisynth',
    authorRole: 'creator',
    postFormat: 'thread',
    spaceChannel: 'threads',
    body: 'Hot take for independent producers: finishing a 2-minute arrangement with real space in the midrange beats spending 3 weeks tweaking 14 layered snare samples. Keep the groove breathing.',
    mediaType: 'none',
    hashtags: ['production', 'threads', 'mixing'],
    likesCount: 64,
    repostsCount: 18,
    commentsCount: 2,
    sharesCount: 14,
    isPublic: true,
    createdAtMs: Date.now() - 2 * 60 * 60 * 1000,
    updatedAtMs: Date.now() - 2 * 60 * 60 * 1000,
  },
  {
    id: 'seed_post_pin',
    authorId: 'seed_creator_nairobi',
    authorName: 'Nairobi Analog Club',
    authorHandle: '@nairobianalog',
    authorRole: 'creator',
    postFormat: 'pin',
    spaceChannel: 'boards',
    title: 'Studio Aesthetic & Hardware Inspiration Board',
    body: 'Morning desk setup: TR-808 rhythms, handwritten chorus drafts, tape reels, and iced soda. Saving this to our visual reference wall.',
    mediaType: 'image',
    mediaUrl: STUDIO_IMAGES.socialInspirationBoard,
    hashtags: ['inspiration', 'hardware', 'moodboard'],
    likesCount: 53,
    repostsCount: 12,
    commentsCount: 1,
    sharesCount: 9,
    isPublic: true,
    createdAtMs: Date.now() - 4 * 60 * 60 * 1000,
    updatedAtMs: Date.now() - 4 * 60 * 60 * 1000,
  },
  {
    id: 'seed_post_question',
    authorId: 'seed_creator_tunde',
    authorName: 'Tunde Mix',
    authorHandle: '@tundemix',
    authorRole: 'creator',
    postFormat: 'question',
    spaceChannel: 'communities',
    title: 'Q&A: Best sidechain ratio between Log Drum and Kick on club speakers?',
    body: 'Working on an Amapiano bounce at 114 BPM. What release time and dynamic EQ dip keeps the sub heavy without pumping the vocal?',
    mediaType: 'none',
    hashtags: ['qa', 'amapiano', 'mastering'],
    likesCount: 19,
    repostsCount: 2,
    commentsCount: 2,
    sharesCount: 3,
    isPublic: true,
    createdAtMs: Date.now() - 6 * 60 * 60 * 1000,
    updatedAtMs: Date.now() - 6 * 60 * 60 * 1000,
  },
  {
    id: 'seed_post_pro',
    authorId: 'seed_creator_amara',
    authorName: 'Amara Beats',
    authorHandle: '@amarabeats',
    authorRole: 'artist',
    postFormat: 'pro',
    spaceChannel: 'boards',
    title: 'Looking for Two Vocalists & a Mastering Engineer for Summer EP',
    body: '4-track Afro-fusion project ready at 48kHz stems. Open to split-sheet collaborations and remote session swaps directly through SoundDeck.',
    mediaType: 'none',
    hashtags: ['collab', 'vocals', 'hiring'],
    likesCount: 27,
    repostsCount: 8,
    commentsCount: 1,
    sharesCount: 6,
    isPublic: true,
    createdAtMs: Date.now() - 9 * 60 * 60 * 1000,
    updatedAtMs: Date.now() - 9 * 60 * 60 * 1000,
  },
];

export const SEED_POST_COMMENTS: Record<string, SoundDeckSocialComment[]> = {
  seed_long_youth_doc: [
    {
      id: 'seed_c_doc_1',
      postId: 'seed_long_youth_doc',
      authorId: 'seed_creator_tunde',
      authorName: 'Tunde Mix',
      text: '10:40 The breakdown of recording clean vocals in an untreated bedroom saved me so much money 🙌🔥',
      isBestAnswer: false,
      createdAtMs: Date.now() - 4 * 60 * 1000,
    },
    {
      id: 'seed_c_doc_2',
      postId: 'seed_long_youth_doc',
      authorId: 'seed_creator_nairobi',
      authorName: 'Nairobi Analog Club',
      text: '04:12 Big love from East Africa! Every young creator should watch this full 26-minute episode.',
      isBestAnswer: false,
      createdAtMs: Date.now() - 2 * 60 * 1000,
    },
  ],
  seed_long_masterclass: [
    {
      id: 'seed_c_master_1',
      postId: 'seed_long_masterclass',
      authorId: 'seed_creator_kofi',
      authorName: 'Kofi Synth',
      text: '20:10 The UI spacing section made everything click immediately.',
      isBestAnswer: false,
      createdAtMs: Date.now() - 6 * 60 * 1000,
    },
    {
      id: 'seed_c_master_2',
      postId: 'seed_long_masterclass',
      authorId: 'seed_creator_zuri',
      authorName: 'DJ Zuri',
      text: '07:00 Bookmarking this whole tutorial to build my community showcase this weekend!',
      isBestAnswer: false,
      createdAtMs: Date.now() - 3 * 60 * 1000,
    },
  ],
  seed_long_talent_podcast: [
    {
      id: 'seed_c_pod_1',
      postId: 'seed_long_talent_podcast',
      authorId: 'seed_creator_amara',
      authorName: 'Amara Beats',
      text: '08:50 Duets and remixes really are the fastest way to meet collaborators from another continent 🌍',
      isBestAnswer: false,
      createdAtMs: Date.now() - 5 * 60 * 1000,
    },
  ],
  seed_post_tech: [
    {
      id: 'seed_c_tech_1',
      postId: 'seed_post_tech',
      authorId: 'seed_creator_kofi',
      authorName: 'Kofi Synth',
      text: 'TypeScript full-stack monorepos with Vite middleware and Firestore have been an absolute game changer.',
      isBestAnswer: true,
      createdAtMs: Date.now() - 8 * 60 * 1000,
    },
  ],
  seed_post_livestream: [
    {
      id: 'seed_c_1',
      postId: 'seed_post_livestream',
      authorId: 'seed_creator_kofi',
      authorName: 'Kofi Synth',
      text: 'The log drum pocket around bar 8 hits really clean. Try nudging the shaker +6ms back.',
      isBestAnswer: false,
      createdAtMs: Date.now() - 12 * 60 * 1000,
    },
    {
      id: 'seed_c_2',
      postId: 'seed_post_livestream',
      authorId: 'seed_creator_zuri',
      authorName: 'DJ Zuri',
      text: 'Can you share the 112 BPM stem preview when the livestream wraps?',
      isBestAnswer: false,
      createdAtMs: Date.now() - 7 * 60 * 1000,
    },
  ],
  seed_post_reel: [
    {
      id: 'seed_c_3',
      postId: 'seed_post_reel',
      authorId: 'seed_creator_amara',
      authorName: 'Amara Beats',
      text: 'That filter sweep into the bass drop is super smooth!',
      isBestAnswer: false,
      createdAtMs: Date.now() - 34 * 60 * 1000,
    },
  ],
  seed_post_thread: [
    {
      id: 'seed_c_4',
      postId: 'seed_post_thread',
      authorId: 'seed_creator_tunde',
      authorName: 'Tunde Mix',
      text: '100% agree. Leaving 2–4kHz open for the vocal instantly makes beats sound twice as wide.',
      isBestAnswer: false,
      createdAtMs: Date.now() - 95 * 60 * 1000,
    },
    {
      id: 'seed_c_5',
      postId: 'seed_post_thread',
      authorId: 'seed_creator_nairobi',
      authorName: 'Nairobi Analog Club',
      text: 'Two-bar mute drops beat adding extra percussion every single time.',
      isBestAnswer: false,
      createdAtMs: Date.now() - 62 * 60 * 1000,
    },
  ],
  seed_post_pin: [
    {
      id: 'seed_c_6',
      postId: 'seed_post_pin',
      authorId: 'seed_creator_amara',
      authorName: 'Amara Beats',
      text: 'Warm analog desk vibe — saving this to my studio layout folder.',
      isBestAnswer: false,
      createdAtMs: Date.now() - 140 * 60 * 1000,
    },
  ],
  seed_post_question: [
    {
      id: 'seed_c_7',
      postId: 'seed_post_question',
      authorId: 'seed_creator_kofi',
      authorName: 'Kofi Synth',
      text: 'Use a fast 3:1 duck keyed strictly from the kick transient (55–90Hz band only) with 75ms release so the sub glides right back in without touching the vocal.',
      isBestAnswer: true,
      createdAtMs: Date.now() - 5 * 60 * 60 * 1000,
    },
    {
      id: 'seed_c_8',
      postId: 'seed_post_question',
      authorId: 'seed_creator_zuri',
      authorName: 'DJ Zuri',
      text: 'Seconding dynamic EQ on 65Hz instead of full-band compression—club rigs translate way cleaner.',
      isBestAnswer: false,
      createdAtMs: Date.now() - 4 * 60 * 60 * 1000,
    },
  ],
  seed_post_pro: [
    {
      id: 'seed_c_9',
      postId: 'seed_post_pro',
      authorId: 'seed_creator_tunde',
      authorName: 'Tunde Mix',
      text: 'Available for mastering this week — sent you a quick message in Direct Chats!',
      isBestAnswer: false,
      createdAtMs: Date.now() - 7 * 60 * 60 * 1000,
    },
  ],
};

export const SEED_CHANNEL_MESSAGES: SoundDeckSocialMessage[] = [
  {
    id: 'seed_msg_1',
    roomId: 'room_general_lounge',
    roomType: 'channel',
    senderId: 'seed_creator_amara',
    senderName: 'Amara Beats',
    text: 'Welcome to SoundDeck Social! Drop what you are working on today or share a status above.',
    participants: [],
    isPublicChannel: true,
    createdAtMs: Date.now() - 32 * 60 * 1000,
  },
  {
    id: 'seed_msg_2',
    roomId: 'room_tech_and_ai',
    roomType: 'channel',
    senderId: 'seed_creator_elena',
    senderName: 'Elena Rostova',
    text: 'Anyone testing real-time WebRTC audio streaming pipelines in Vite today?',
    participants: [],
    isPublicChannel: true,
    createdAtMs: Date.now() - 22 * 60 * 1000,
  },
  {
    id: 'seed_msg_3',
    roomId: 'room_gaming_leisure',
    roomType: 'channel',
    senderId: 'seed_creator_zuri',
    senderName: 'DJ Zuri',
    text: 'Setting up the weekend gaming and lofi beat stream room in #video-and-streams!',
    participants: [],
    isPublicChannel: true,
    createdAtMs: Date.now() - 9 * 60 * 1000,
  },
];
