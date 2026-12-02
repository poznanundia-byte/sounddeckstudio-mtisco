import { type SoundDeckSocialPost } from './sounddeckSocial';

export interface UserInteractionProfile {
  likedPostIds: Record<string, boolean>;
  bookmarkedPostIds: Record<string, boolean>;
  commentedPostIds: Record<string, boolean>;
  sharedPostIds: Record<string, boolean>;
  viewDurations: Record<string, number>; // total view time in seconds per postId
  creatorInteractions: Record<string, number>; // weight score per author handle
  hashtagPreferences: Record<string, number>; // weight score per hashtag
  lastUpdatedMs: number;
}

const FOR_YOU_STORAGE_KEY = 'sounddeck_for_you_profile_v1';

export function loadUserInteractionProfile(): UserInteractionProfile {
  if (typeof window === 'undefined') {
    return {
      likedPostIds: {},
      bookmarkedPostIds: {},
      commentedPostIds: {},
      sharedPostIds: {},
      viewDurations: {},
      creatorInteractions: {},
      hashtagPreferences: {},
      lastUpdatedMs: Date.now(),
    };
  }
  try {
    const raw = window.localStorage.getItem(FOR_YOU_STORAGE_KEY);
    if (!raw) {
      return {
        likedPostIds: {},
        bookmarkedPostIds: {},
        commentedPostIds: {},
        sharedPostIds: {},
        viewDurations: {},
        creatorInteractions: {},
        hashtagPreferences: {},
        lastUpdatedMs: Date.now(),
      };
    }
    const parsed = JSON.parse(raw) as UserInteractionProfile;
    return {
      likedPostIds: parsed.likedPostIds || {},
      bookmarkedPostIds: parsed.bookmarkedPostIds || {},
      commentedPostIds: parsed.commentedPostIds || {},
      sharedPostIds: parsed.sharedPostIds || {},
      viewDurations: parsed.viewDurations || {},
      creatorInteractions: parsed.creatorInteractions || {},
      hashtagPreferences: parsed.hashtagPreferences || {},
      lastUpdatedMs: parsed.lastUpdatedMs || Date.now(),
    };
  } catch {
    return {
      likedPostIds: {},
      bookmarkedPostIds: {},
      commentedPostIds: {},
      sharedPostIds: {},
      viewDurations: {},
      creatorInteractions: {},
      hashtagPreferences: {},
      lastUpdatedMs: Date.now(),
    };
  }
}

export function saveUserInteractionProfile(profile: UserInteractionProfile): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FOR_YOU_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage errors
  }
}

export function recordPostInteraction(
  postId: string,
  authorHandle: string,
  hashtags: string[],
  action: 'like' | 'bookmark' | 'comment' | 'share' | 'view',
  viewSeconds = 0
): UserInteractionProfile {
  const profile = loadUserInteractionProfile();
  const cleanHandle = authorHandle.toLowerCase().trim();

  if (action === 'like') {
    profile.likedPostIds[postId] = true;
    profile.creatorInteractions[cleanHandle] = (profile.creatorInteractions[cleanHandle] || 0) + 15;
  } else if (action === 'bookmark') {
    profile.bookmarkedPostIds[postId] = true;
    profile.creatorInteractions[cleanHandle] = (profile.creatorInteractions[cleanHandle] || 0) + 20;
  } else if (action === 'comment') {
    profile.commentedPostIds[postId] = true;
    profile.creatorInteractions[cleanHandle] = (profile.creatorInteractions[cleanHandle] || 0) + 25;
  } else if (action === 'share') {
    profile.sharedPostIds[postId] = true;
    profile.creatorInteractions[cleanHandle] = (profile.creatorInteractions[cleanHandle] || 0) + 30;
  } else if (action === 'view') {
    const prevSec = profile.viewDurations[postId] || 0;
    profile.viewDurations[postId] = prevSec + viewSeconds;
    if (viewSeconds > 3) {
      profile.creatorInteractions[cleanHandle] = (profile.creatorInteractions[cleanHandle] || 0) + Math.min(viewSeconds, 15);
    }
  }

  for (const tag of hashtags) {
    const cleanTag = tag.replace('#', '').toLowerCase().trim();
    if (!cleanTag) continue;
    const weightDelta = action === 'share' ? 10 : action === 'comment' ? 8 : action === 'like' || action === 'bookmark' ? 6 : Math.min(viewSeconds * 0.5, 4);
    profile.hashtagPreferences[cleanTag] = (profile.hashtagPreferences[cleanTag] || 0) + weightDelta;
  }

  profile.lastUpdatedMs = Date.now();
  saveUserInteractionProfile(profile);
  return profile;
}

export function computePostForYouScore(post: SoundDeckSocialPost, profile: UserInteractionProfile): number {
  let score = 0;
  const creatorKey = (post.authorHandle || '').toLowerCase().trim();
  const creatorScore = profile.creatorInteractions[creatorKey] || 0;
  score += creatorScore * 1.5;

  if (profile.likedPostIds[post.id]) score += 50;
  if (profile.bookmarkedPostIds[post.id]) score += 60;
  if (profile.commentedPostIds[post.id]) score += 75;
  if (profile.sharedPostIds[post.id]) score += 90;

  const viewSec = profile.viewDurations[post.id] || 0;
  score += Math.min(viewSec * 2, 40);

  const tags = post.hashtags || [];
  for (const tag of tags) {
    const cleanTag = tag.replace('#', '').toLowerCase().trim();
    if (profile.hashtagPreferences[cleanTag]) {
      score += (profile.hashtagPreferences[cleanTag] || 0) * 2;
    }
  }

  // Base engagement velocity
  const likesCount = post.likesCount || 0;
  const commentsCount = post.commentsCount || 0;
  score += Math.log10(likesCount + 10) * 15;
  score += Math.log10(commentsCount + 5) * 10;

  // Recency decay bonus (posts under 24 hours get a boost)
  const postAgeHours = (Date.now() - (post.createdAtMs || Date.now())) / (1000 * 60 * 60);
  if (postAgeHours < 24) {
    score += (24 - postAgeHours) * 2;
  }

  return Math.round(score * 10) / 10;
}

export function sortPostsForYou(posts: SoundDeckSocialPost[], profile: UserInteractionProfile): SoundDeckSocialPost[] {
  const scored = posts.map((post) => ({
    post,
    score: computePostForYouScore(post, profile),
  }));

  scored.sort((a, b) => b.score - a.score);
  return scored.map((item) => item.post);
}
