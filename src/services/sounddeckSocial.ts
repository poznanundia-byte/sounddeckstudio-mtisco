import {
  doc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  runTransaction,
  collection,
  query,
  where,
  limit,
  onSnapshot,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { GlobalGrooveStyle } from '../audio/studioAudio';

export type SoundDeckPostFormat =
  | 'post'
  | 'photo'
  | 'video'
  | 'reel'
  | 'livestream'
  | 'thread'
  | 'news'
  | 'discussion'
  | 'pin'
  | 'pro'
  | 'question'
  | 'blog'
  | 'poll'
  | 'playlist';

export type SoundDeckMediaType = 'none' | 'image' | 'video' | 'audio';

export interface SoundDeckSocialPost {
  id: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  authorAvatar?: string;
  authorRole: 'artist' | 'creator' | 'dj' | 'listener';
  postFormat: SoundDeckPostFormat;
  spaceChannel: string;
  title?: string;
  body: string;
  mediaType: SoundDeckMediaType;
  mediaUrl?: string;
  mediaPosterUrl?: string;
  trackTitle?: string;
  bpm?: number;
  pollOptions?: string[];
  pollVotes?: Record<string, string[]>;
  emojiReactions?: Record<string, string[]>;
  editMetaJson?: string;
  videoMetaJson?: string;
  playlistId?: string;
  playlistTitle?: string;
  hashtags: string[];
  likesCount: number;
  repostsCount: number;
  commentsCount: number;
  sharesCount?: number;
  viewsCount?: number;
  isPinned?: boolean;
  isPublic: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SoundDeckSocialComment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  text: string;
  isBestAnswer: boolean;
  createdAtMs: number;
}

export type SoundDeckStoryBgTheme = 'obsidian' | 'amber' | 'emerald' | 'rose' | 'cobalt';

export interface SoundDeckSocialStory {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  caption: string;
  mediaType: 'text' | 'image' | 'video' | 'audio';
  mediaUrl?: string;
  bgTheme: SoundDeckStoryBgTheme;
  expiresAtMs: number;
  createdAtMs: number;
}

export interface SoundDeckSocialConnection {
  id: string;
  followerId: string;
  targetId: string;
  followerName: string;
  targetName: string;
  createdAtMs: number;
}

export interface SoundDeckSocialMessage {
  id: string;
  roomId: string;
  roomType: 'channel' | 'dm';
  senderId: string;
  senderName: string;
  senderAvatar?: string;
  text: string;
  participants: string[];
  isPublicChannel: boolean;
  createdAtMs: number;
}

function sanitizeSocialAvatar(url?: string): string | undefined {
  if (!url || typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 45000) return undefined;
  return trimmed;
}

function sanitizeSocialMediaUrl(url?: string): string | undefined {
  if (!url || typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 450000) return undefined;
  return trimmed;
}

export async function createSoundDeckPost(payload: {
  authorId: string;
  authorName: string;
  authorHandle: string;
  authorAvatar?: string;
  authorRole?: 'artist' | 'creator' | 'dj' | 'listener';
  postFormat: SoundDeckPostFormat;
  spaceChannel: string;
  title?: string;
  body: string;
  mediaType: SoundDeckMediaType;
  mediaUrl?: string;
  mediaPosterUrl?: string;
  trackTitle?: string;
  bpm?: number;
  pollOptions?: string[];
  editMetaJson?: string;
  videoMetaJson?: string;
  playlistId?: string;
  playlistTitle?: string;
  hashtags?: string[];
}): Promise<string> {
  const path = 'social_posts';
  try {
    const cleanTags = (payload.hashtags || [])
      .map((t) => t.trim().replace(/^#+/, '').slice(0, 32))
      .filter(Boolean)
      .slice(0, 8);
    const safeAvatar = sanitizeSocialAvatar(payload.authorAvatar);
    const safeMedia = sanitizeSocialMediaUrl(payload.mediaUrl);
    const safePoster = sanitizeSocialAvatar(payload.mediaPosterUrl);

    const docData: Record<string, unknown> = {
      authorId: payload.authorId,
      authorName: payload.authorName.trim().slice(0, 80) || 'SoundDeck Creator',
      authorHandle: payload.authorHandle.trim().slice(0, 64) || '@creator',
      authorRole: payload.authorRole || 'creator',
      postFormat: payload.postFormat,
      spaceChannel: payload.spaceChannel.trim().slice(0, 40) || 'feed',
      body: payload.body.trim().slice(0, 3000) || 'Shared on SoundDeck Social.',
      mediaType: payload.mediaType,
      likesCount: 0,
      repostsCount: 0,
      commentsCount: 0,
      sharesCount: 0,
      viewsCount: 0,
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (safeAvatar) docData.authorAvatar = safeAvatar;
    if (payload.title && payload.title.trim()) docData.title = payload.title.trim().slice(0, 140);
    if (safeMedia) docData.mediaUrl = safeMedia;
    if (safePoster) docData.mediaPosterUrl = safePoster;
    if (payload.trackTitle && payload.trackTitle.trim()) {
      docData.trackTitle = payload.trackTitle.trim().slice(0, 120);
    }
    if (typeof payload.bpm === 'number' && Number.isFinite(payload.bpm)) {
      docData.bpm = Math.min(240, Math.max(40, Math.round(payload.bpm)));
    }
    if (Array.isArray(payload.pollOptions) && payload.pollOptions.length >= 2) {
      docData.pollOptions = payload.pollOptions.map((o) => o.trim().slice(0, 80)).filter(Boolean).slice(0, 6);
      docData.pollVotes = {};
    }
    if (payload.editMetaJson && payload.editMetaJson.trim()) {
      docData.editMetaJson = payload.editMetaJson.trim().slice(0, 2000);
    }
    if (payload.videoMetaJson && payload.videoMetaJson.trim()) {
      docData.videoMetaJson = payload.videoMetaJson.trim().slice(0, 4000);
    }
    if (payload.playlistId && payload.playlistId.trim()) {
      docData.playlistId = payload.playlistId.trim().slice(0, 128);
      if (payload.playlistTitle && payload.playlistTitle.trim()) {
        docData.playlistTitle = payload.playlistTitle.trim().slice(0, 120);
      }
    }
    if (cleanTags.length > 0) docData.hashtags = cleanTags;

    const docRef = await addDoc(collection(db, path), docData);
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSoundDeckPostMetrics(
  postId: string,
  patch: Partial<{ likesCount: number; repostsCount: number; sharesCount: number; viewsCount: number }>
): Promise<void> {
  const path = `social_posts/${postId}`;
  try {
    const nextPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (typeof patch.likesCount === 'number') {
      nextPatch.likesCount = Math.max(0, Math.min(1000000, Math.round(patch.likesCount)));
    }
    if (typeof patch.repostsCount === 'number') {
      nextPatch.repostsCount = Math.max(0, Math.min(1000000, Math.round(patch.repostsCount)));
    }
    if (typeof patch.sharesCount === 'number') {
      nextPatch.sharesCount = Math.max(0, Math.min(1000000, Math.round(patch.sharesCount)));
    }
    if (typeof patch.viewsCount === 'number') {
      nextPatch.viewsCount = Math.max(0, Math.min(10000000, Math.round(patch.viewsCount)));
    }
    await updateDoc(doc(db, 'social_posts', postId), nextPatch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordSocialPostView(postId: string, currentViewsCount = 0): Promise<void> {
  if (!postId || postId.startsWith('seed_')) return;
  try {
    await updateDoc(doc(db, 'social_posts', postId), {
      viewsCount: Math.max(0, Math.min(10000000, Math.round(currentViewsCount) + 1)),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // non-fatal metric increment
  }
}

export async function deleteSoundDeckPost(postId: string): Promise<void> {
  const path = `social_posts/${postId}`;
  try {
    await deleteDoc(doc(db, 'social_posts', postId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function togglePinSoundDeckPost(postId: string, isPinned: boolean): Promise<void> {
  const path = `social_posts/${postId}`;
  try {
    await updateDoc(doc(db, 'social_posts', postId), {
      isPinned,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeSoundDeckPosts(
  onData: (posts: SoundDeckSocialPost[]) => void
): Unsubscribe {
  const path = 'social_posts';
  const q = query(
    collection(db, path),
    where('isPublic', '==', true),
    limit(100)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: SoundDeckSocialPost[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            authorId: String(data.authorId || ''),
            authorName: String(data.authorName || 'SoundDeck Creator'),
            authorHandle: String(data.authorHandle || '@creator'),
            authorAvatar: typeof data.authorAvatar === 'string' ? data.authorAvatar : undefined,
            authorRole: (data.authorRole as SoundDeckSocialPost['authorRole']) || 'creator',
            postFormat: (data.postFormat as SoundDeckPostFormat) || 'post',
            spaceChannel: String(data.spaceChannel || 'feed'),
            title: typeof data.title === 'string' ? data.title : undefined,
            body: String(data.body || ''),
            mediaType: (data.mediaType as SoundDeckMediaType) || 'none',
            mediaUrl: typeof data.mediaUrl === 'string' ? data.mediaUrl : undefined,
            mediaPosterUrl: typeof data.mediaPosterUrl === 'string' ? data.mediaPosterUrl : undefined,
            trackTitle: typeof data.trackTitle === 'string' ? data.trackTitle : undefined,
            bpm: typeof data.bpm === 'number' ? data.bpm : undefined,
            pollOptions: Array.isArray(data.pollOptions) ? data.pollOptions.map(String) : undefined,
            pollVotes: data.pollVotes && typeof data.pollVotes === 'object' ? (data.pollVotes as Record<string, string[]>) : undefined,
            emojiReactions:
              data.emojiReactions && typeof data.emojiReactions === 'object'
                ? (data.emojiReactions as Record<string, string[]>)
                : undefined,
            editMetaJson: typeof data.editMetaJson === 'string' ? data.editMetaJson : undefined,
            videoMetaJson: typeof data.videoMetaJson === 'string' ? data.videoMetaJson : undefined,
            playlistId: typeof data.playlistId === 'string' ? data.playlistId : undefined,
            playlistTitle: typeof data.playlistTitle === 'string' ? data.playlistTitle : undefined,
            hashtags: Array.isArray(data.hashtags) ? data.hashtags.map(String) : [],
            likesCount: typeof data.likesCount === 'number' ? data.likesCount : 0,
            repostsCount: typeof data.repostsCount === 'number' ? data.repostsCount : 0,
            commentsCount: typeof data.commentsCount === 'number' ? data.commentsCount : 0,
            sharesCount: typeof data.sharesCount === 'number' ? data.sharesCount : 0,
            viewsCount: typeof data.viewsCount === 'number' ? data.viewsCount : 0,
            isPinned: Boolean(data.isPinned),
            isPublic: Boolean(data.isPublic),
            createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
            updatedAtMs: data.updatedAt?.toMillis?.() ?? Date.now(),
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function toggleSocialPostEmojiReaction(
  postId: string,
  emoji: string,
  userId: string
): Promise<void> {
  const path = `social_posts/${postId}`;
  const cleanEmoji = emoji.trim().slice(0, 12);
  if (!cleanEmoji || !userId) return;
  try {
    const postRef = doc(db, 'social_posts', postId);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(postRef);
      if (!snap.exists()) return;
      const data = snap.data();
      const raw =
        data.emojiReactions && typeof data.emojiReactions === 'object'
          ? (data.emojiReactions as Record<string, unknown>)
          : {};
      const next: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(raw)) {
        if (Object.keys(next).length >= 12) break;
        if (Array.isArray(v) && v.length > 0) {
          next[k] = v.map(String).slice(0, 500);
        }
      }
      const existingList = next[cleanEmoji] || [];
      if (existingList.includes(userId)) {
        const filtered = existingList.filter((id) => id !== userId);
        if (filtered.length > 0) next[cleanEmoji] = filtered;
        else delete next[cleanEmoji];
      } else {
        if (Object.keys(next).length >= 12 && !next[cleanEmoji]) return;
        next[cleanEmoji] = [...existingList, userId];
      }
      tx.update(postRef, {
        emojiReactions: next,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function voteSoundDeckPoll(postId: string, optionIndex: number, userId: string): Promise<void> {
  const path = `social_posts/${postId}`;
  try {
    const postRef = doc(db, 'social_posts', postId);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(postRef);
      if (!snap.exists()) return;
      const data = snap.data();
      const rawVotes =
        data.pollVotes && typeof data.pollVotes === 'object'
          ? (data.pollVotes as Record<string, unknown>)
          : {};
      const nextVotes: Record<string, string[]> = {};
      const targetKey = String(Math.max(0, Math.min(5, Math.floor(optionIndex))));
      let wasAlreadyOnTarget = false;

      for (const [k, listVal] of Object.entries(rawVotes)) {
        if (!/^[0-5]$/.test(k)) continue;
        const arr = Array.isArray(listVal) ? listVal.map(String) : [];
        if (k === targetKey && arr.includes(userId)) {
          wasAlreadyOnTarget = true;
        }
        nextVotes[k] = arr.filter((id) => id !== userId);
      }

      if (!wasAlreadyOnTarget) {
        const currTarget = nextVotes[targetKey] || [];
        nextVotes[targetKey] = [...currTarget, userId];
      }

      tx.update(postRef, {
        pollVotes: nextVotes,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addSoundDeckPostComment(
  postId: string,
  payload: {
    authorId: string;
    authorName: string;
    authorAvatar?: string;
    text: string;
    currentCommentsCount: number;
  }
): Promise<void> {
  const path = `social_posts/${postId}/comments`;
  try {
    const batch = writeBatch(db);
    const commentRef = doc(collection(db, 'social_posts', postId, 'comments'));
    const postRef = doc(db, 'social_posts', postId);
    const safeAvatar = sanitizeSocialAvatar(payload.authorAvatar);

    const commentData: Record<string, unknown> = {
      postId,
      authorId: payload.authorId,
      authorName: payload.authorName.trim().slice(0, 80) || 'Member',
      text: payload.text.trim().slice(0, 600),
      isBestAnswer: false,
      isPublic: true,
      createdAt: serverTimestamp(),
    };
    if (safeAvatar) commentData.authorAvatar = safeAvatar;

    batch.set(commentRef, commentData);
    batch.update(postRef, {
      commentsCount: Math.max(0, Math.min(100000, Math.round(payload.currentCommentsCount) + 1)),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function toggleSoundDeckCommentBestAnswer(
  postId: string,
  commentId: string,
  isBestAnswer: boolean
): Promise<void> {
  const path = `social_posts/${postId}/comments/${commentId}`;
  try {
    await updateDoc(doc(db, 'social_posts', postId, 'comments', commentId), {
      isBestAnswer: Boolean(isBestAnswer),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSoundDeckPostComment(
  postId: string,
  commentId: string,
  currentCommentsCount: number
): Promise<void> {
  const path = `social_posts/${postId}/comments/${commentId}`;
  try {
    const batch = writeBatch(db);
    const commentRef = doc(db, 'social_posts', postId, 'comments', commentId);
    const postRef = doc(db, 'social_posts', postId);
    batch.delete(commentRef);
    batch.update(postRef, {
      commentsCount: Math.max(0, Math.round(currentCommentsCount) - 1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeSoundDeckPostComments(
  postId: string,
  onData: (comments: SoundDeckSocialComment[]) => void
): Unsubscribe {
  const path = `social_posts/${postId}/comments`;
  const q = query(
    collection(db, 'social_posts', postId, 'comments'),
    where('isPublic', '==', true),
    limit(50)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: SoundDeckSocialComment[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            postId: String(data.postId || postId),
            authorId: String(data.authorId || ''),
            authorName: String(data.authorName || 'Member'),
            authorAvatar: typeof data.authorAvatar === 'string' ? data.authorAvatar : undefined,
            text: String(data.text || ''),
            isBestAnswer: Boolean(data.isBestAnswer),
            createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
          };
        })
        .sort((a, b) => Number(b.isBestAnswer) - Number(a.isBestAnswer) || a.createdAtMs - b.createdAtMs);
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function createSoundDeckStory(payload: {
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  caption: string;
  mediaType: 'text' | 'image' | 'video' | 'audio';
  mediaUrl?: string;
  bgTheme: SoundDeckStoryBgTheme;
}): Promise<string> {
  const path = 'social_stories';
  try {
    const safeAvatar = sanitizeSocialAvatar(payload.authorAvatar);
    const safeMedia = sanitizeSocialMediaUrl(payload.mediaUrl);
    const docData: Record<string, unknown> = {
      authorId: payload.authorId,
      authorName: payload.authorName.trim().slice(0, 80) || 'Creator',
      caption: payload.caption.trim().slice(0, 280) || 'Live in the studio.',
      mediaType: payload.mediaType,
      bgTheme: payload.bgTheme,
      expiresAtMs: Date.now() + 24 * 60 * 60 * 1000,
      isPublic: true,
      createdAt: serverTimestamp(),
    };
    if (safeAvatar) docData.authorAvatar = safeAvatar;
    if (safeMedia) docData.mediaUrl = safeMedia;
    const ref = await addDoc(collection(db, path), docData);
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteSoundDeckStory(storyId: string): Promise<void> {
  const path = `social_stories/${storyId}`;
  try {
    await deleteDoc(doc(db, 'social_stories', storyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeSoundDeckStories(
  onData: (stories: SoundDeckSocialStory[]) => void
): Unsubscribe {
  const path = 'social_stories';
  const q = query(
    collection(db, path),
    where('isPublic', '==', true),
    limit(60)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const now = Date.now();
      const rows: SoundDeckSocialStory[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            authorId: String(data.authorId || ''),
            authorName: String(data.authorName || 'Creator'),
            authorAvatar: typeof data.authorAvatar === 'string' ? data.authorAvatar : undefined,
            caption: String(data.caption || ''),
            mediaType: (data.mediaType as SoundDeckSocialStory['mediaType']) || 'text',
            mediaUrl: typeof data.mediaUrl === 'string' ? data.mediaUrl : undefined,
            bgTheme: (data.bgTheme as SoundDeckStoryBgTheme) || 'amber',
            expiresAtMs: typeof data.expiresAtMs === 'number' ? data.expiresAtMs : now + 86400000,
            createdAtMs: data.createdAt?.toMillis?.() ?? now,
          };
        })
        .filter((s) => s.expiresAtMs > now)
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function connectSoundDeckUser(payload: {
  followerId: string;
  targetId: string;
  followerName: string;
  targetName: string;
}): Promise<void> {
  const safeFollower = payload.followerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60);
  const safeTarget = payload.targetId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60);
  if (!safeFollower || !safeTarget || safeFollower === safeTarget) return;
  const connId = `${safeFollower}_${safeTarget}`;
  const path = `social_connections/${connId}`;
  try {
    await setDoc(doc(db, 'social_connections', connId), {
      followerId: payload.followerId,
      targetId: payload.targetId,
      followerName: payload.followerName.trim().slice(0, 80) || 'Member',
      targetName: payload.targetName.trim().slice(0, 80) || 'Creator',
      isPublic: true,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function disconnectSoundDeckUser(followerId: string, targetId: string): Promise<void> {
  const safeFollower = followerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60);
  const safeTarget = targetId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60);
  if (!safeFollower || !safeTarget) return;
  const connId = `${safeFollower}_${safeTarget}`;
  const path = `social_connections/${connId}`;
  try {
    await deleteDoc(doc(db, 'social_connections', connId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeSoundDeckConnections(
  onData: (connections: SoundDeckSocialConnection[]) => void
): Unsubscribe {
  const path = 'social_connections';
  const q = query(
    collection(db, path),
    where('isPublic', '==', true),
    limit(200)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: SoundDeckSocialConnection[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          followerId: String(data.followerId || ''),
          targetId: String(data.targetId || ''),
          followerName: String(data.followerName || 'Member'),
          targetName: String(data.targetName || 'Creator'),
          createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
        };
      });
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function sendSoundDeckMessage(payload: {
  roomId: string;
  roomType: 'channel' | 'dm';
  senderId: string;
  senderName: string;
  senderAvatar?: string;
  text: string;
  participants: string[];
  isPublicChannel: boolean;
}): Promise<string> {
  const path = 'social_messages';
  try {
    const safeAvatar = sanitizeSocialAvatar(payload.senderAvatar);
    const docData: Record<string, unknown> = {
      roomId: payload.roomId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || 'room_general',
      roomType: payload.roomType,
      senderId: payload.senderId,
      senderName: payload.senderName.trim().slice(0, 80) || 'Member',
      text: payload.text.trim().slice(0, 1200),
      participants: payload.participants.slice(0, 2),
      isPublicChannel: Boolean(payload.isPublicChannel),
      createdAt: serverTimestamp(),
    };
    if (safeAvatar) docData.senderAvatar = safeAvatar;
    const ref = await addDoc(collection(db, path), docData);
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteSoundDeckMessage(messageId: string): Promise<void> {
  const path = `social_messages/${messageId}`;
  try {
    await deleteDoc(doc(db, 'social_messages', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribePublicChannelMessages(
  onData: (messages: SoundDeckSocialMessage[]) => void
): Unsubscribe {
  const path = 'social_messages';
  const q = query(
    collection(db, path),
    where('isPublicChannel', '==', true),
    limit(150)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: SoundDeckSocialMessage[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            roomId: String(data.roomId || 'room_general'),
            roomType: (data.roomType as 'channel' | 'dm') || 'channel',
            senderId: String(data.senderId || ''),
            senderName: String(data.senderName || 'Member'),
            senderAvatar: typeof data.senderAvatar === 'string' ? data.senderAvatar : undefined,
            text: String(data.text || ''),
            participants: Array.isArray(data.participants) ? data.participants.map(String) : [],
            isPublicChannel: Boolean(data.isPublicChannel),
            createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
          };
        })
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeLiveRoomMessages(
  roomId: string,
  onData: (messages: SoundDeckSocialMessage[]) => void
): Unsubscribe {
  const safeRoomId = roomId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!safeRoomId) {
    onData([]);
    return () => {};
  }
  const path = 'social_messages';
  const q = query(
    collection(db, path),
    where('isPublicChannel', '==', true),
    where('roomId', '==', safeRoomId),
    limit(120)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: SoundDeckSocialMessage[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            roomId: String(data.roomId || safeRoomId),
            roomType: (data.roomType as 'channel' | 'dm') || 'channel',
            senderId: String(data.senderId || ''),
            senderName: String(data.senderName || 'Member'),
            senderAvatar: typeof data.senderAvatar === 'string' ? data.senderAvatar : undefined,
            text: String(data.text || ''),
            participants: Array.isArray(data.participants) ? data.participants.map(String) : [],
            isPublicChannel: Boolean(data.isPublicChannel),
            createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
          };
        })
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeMyDmMessages(
  uid: string,
  onData: (messages: SoundDeckSocialMessage[]) => void
): Unsubscribe {
  const path = 'social_messages';
  const q = query(
    collection(db, path),
    where('participants', 'array-contains', uid),
    limit(150)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: SoundDeckSocialMessage[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            roomId: String(data.roomId || ''),
            roomType: (data.roomType as 'channel' | 'dm') || 'dm',
            senderId: String(data.senderId || ''),
            senderName: String(data.senderName || 'Member'),
            senderAvatar: typeof data.senderAvatar === 'string' ? data.senderAvatar : undefined,
            text: String(data.text || ''),
            participants: Array.isArray(data.participants) ? data.participants.map(String) : [],
            isPublicChannel: Boolean(data.isPublicChannel),
            createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
          };
        })
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

// ============================================================================
// Collaborative Social Playlists & Real-Time Upvote Track Queues
// ============================================================================
export interface SoundDeckPlaylist {
  id: string;
  title: string;
  description?: string;
  creatorId: string;
  creatorName: string;
  contextType: 'post' | 'community';
  currentTrackId?: string;
  isPlaying: boolean;
  tracksCount: number;
  isPublic: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SoundDeckPlaylistTrack {
  id: string;
  playlistId: string;
  title: string;
  artistName: string;
  genre: string;
  style: GlobalGrooveStyle;
  bpm: number;
  projectId?: string;
  addedById: string;
  addedByName: string;
  upvoterIds: string[];
  upvotesCount: number;
  status: 'queued' | 'playing' | 'played';
  isPublic: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export function sortCollaborativePlaylistTracks<
  T extends {
    id: string;
    upvotesCount: number;
    status: 'queued' | 'playing' | 'played';
    createdAtMs: number;
  }
>(tracks: T[], currentTrackId?: string | null): T[] {
  const playing: T[] = [];
  const queued: T[] = [];
  const played: T[] = [];

  for (const t of tracks) {
    if (currentTrackId && t.id === currentTrackId) {
      playing.push(t);
    } else if (t.status === 'played') {
      played.push(t);
    } else {
      queued.push(t);
    }
  }

  queued.sort((a, b) => b.upvotesCount - a.upvotesCount || a.createdAtMs - b.createdAtMs);
  played.sort((a, b) => b.createdAtMs - a.createdAtMs);
  return [...playing, ...queued, ...played];
}

export async function createSoundDeckPlaylist(payload: {
  creatorId: string;
  creatorName: string;
  title: string;
  description?: string;
  contextType: 'post' | 'community';
}): Promise<string> {
  const path = 'social_playlists';
  try {
    const docData: Record<string, unknown> = {
      title: payload.title.trim().slice(0, 120) || 'Collaborative Studio Queue',
      creatorId: payload.creatorId,
      creatorName: payload.creatorName.trim().slice(0, 80) || 'Creator',
      contextType: payload.contextType,
      isPlaying: false,
      tracksCount: 0,
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (payload.description && payload.description.trim()) {
      docData.description = payload.description.trim().slice(0, 300);
    }
    const ref = await addDoc(collection(db, path), docData);
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function addTrackToSocialPlaylist(
  playlistId: string,
  payload: {
    title: string;
    artistName: string;
    genre: string;
    style: GlobalGrooveStyle;
    bpm: number;
    projectId?: string;
    addedById: string;
    addedByName: string;
    currentTracksCount: number;
  }
): Promise<string> {
  const path = `social_playlists/${playlistId}/tracks`;
  try {
    const batch = writeBatch(db);
    const trackRef = doc(collection(db, 'social_playlists', playlistId, 'tracks'));
    const playlistRef = doc(db, 'social_playlists', playlistId);

    const trackData: Record<string, unknown> = {
      playlistId,
      title: payload.title.trim().slice(0, 120) || 'Untitled Studio Track',
      artistName: payload.artistName.trim().slice(0, 80) || payload.addedByName.trim().slice(0, 80) || 'Artist',
      genre: payload.genre.trim().slice(0, 40) || 'Afrobeats',
      style: payload.style,
      bpm: Math.max(40, Math.min(240, Math.round(payload.bpm || 112))),
      addedById: payload.addedById,
      addedByName: payload.addedByName.trim().slice(0, 80) || 'Member',
      upvoterIds: [payload.addedById],
      upvotesCount: 1,
      status: 'queued',
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (payload.projectId && /^[a-zA-Z0-9_-]+$/.test(payload.projectId)) {
      trackData.projectId = payload.projectId.slice(0, 128);
    }

    batch.set(trackRef, trackData);
    batch.update(playlistRef, {
      tracksCount: Math.max(0, Math.min(200, Math.round(payload.currentTracksCount) + 1)),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return trackRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function toggleUpvoteSocialPlaylistTrack(
  playlistId: string,
  trackId: string,
  userId: string
): Promise<void> {
  const path = `social_playlists/${playlistId}/tracks/${trackId}`;
  try {
    const trackRef = doc(db, 'social_playlists', playlistId, 'tracks', trackId);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(trackRef);
      if (!snap.exists()) return;
      const data = snap.data();
      const existingIds = Array.isArray(data.upvoterIds) ? data.upvoterIds.map(String) : [];
      const hasUpvoted = existingIds.includes(userId);
      const nextIds = hasUpvoted
        ? existingIds.filter((id) => id !== userId)
        : existingIds.length < 100
        ? [...existingIds, userId]
        : existingIds;
      const nextCount = Math.max(0, (typeof data.upvotesCount === 'number' ? data.upvotesCount : existingIds.length) + (hasUpvoted ? -1 : 1));
      tx.update(trackRef, {
        upvoterIds: nextIds,
        upvotesCount: nextCount,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function controlSocialPlaylistPlayback(
  playlist: SoundDeckPlaylist,
  tracks: SoundDeckPlaylistTrack[],
  action: 'play' | 'pause' | 'next' | 'select',
  targetTrackId?: string
): Promise<void> {
  const path = `social_playlists/${playlist.id}`;
  try {
    const sorted = sortCollaborativePlaylistTracks(tracks, playlist.currentTrackId);
    const playlistRef = doc(db, 'social_playlists', playlist.id);
    const batch = writeBatch(db);

    if (action === 'pause') {
      batch.update(playlistRef, { isPlaying: false, updatedAt: serverTimestamp() });
      await batch.commit();
      return;
    }

    if (action === 'play') {
      const activeId =
        playlist.currentTrackId && sorted.some((t) => t.id === playlist.currentTrackId)
          ? playlist.currentTrackId
          : sorted.find((t) => t.status === 'queued')?.id || sorted[0]?.id;
      if (!activeId) return;
      batch.update(playlistRef, {
        currentTrackId: activeId,
        isPlaying: true,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'social_playlists', playlist.id, 'tracks', activeId), {
        status: 'playing',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return;
    }

    if (action === 'next') {
      if (playlist.currentTrackId) {
        const currExists = sorted.some((t) => t.id === playlist.currentTrackId);
        if (currExists) {
          batch.update(doc(db, 'social_playlists', playlist.id, 'tracks', playlist.currentTrackId), {
            status: 'played',
            updatedAt: serverTimestamp(),
          });
        }
      }
      const nextTrack = sorted.find(
        (t) => t.status === 'queued' && t.id !== playlist.currentTrackId
      );
      if (nextTrack) {
        batch.update(playlistRef, {
          currentTrackId: nextTrack.id,
          isPlaying: true,
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'social_playlists', playlist.id, 'tracks', nextTrack.id), {
          status: 'playing',
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(playlistRef, {
          isPlaying: false,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return;
    }

    if (action === 'select' && targetTrackId) {
      if (playlist.currentTrackId && playlist.currentTrackId !== targetTrackId) {
        const prevExists = sorted.some((t) => t.id === playlist.currentTrackId);
        if (prevExists) {
          batch.update(doc(db, 'social_playlists', playlist.id, 'tracks', playlist.currentTrackId), {
            status: 'queued',
            updatedAt: serverTimestamp(),
          });
        }
      }
      batch.update(doc(db, 'social_playlists', playlist.id, 'tracks', targetTrackId), {
        status: 'playing',
        updatedAt: serverTimestamp(),
      });
      batch.update(playlistRef, {
        currentTrackId: targetTrackId,
        isPlaying: true,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeTrackFromSocialPlaylist(
  playlistId: string,
  trackId: string,
  currentTracksCount: number
): Promise<void> {
  const path = `social_playlists/${playlistId}/tracks/${trackId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'social_playlists', playlistId, 'tracks', trackId));
    batch.update(doc(db, 'social_playlists', playlistId), {
      tracksCount: Math.max(0, Math.round(currentTracksCount) - 1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeSoundDeckPlaylists(
  onData: (playlists: SoundDeckPlaylist[]) => void
): Unsubscribe {
  const path = 'social_playlists';
  const q = query(collection(db, path), where('isPublic', '==', true), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: SoundDeckPlaylist[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title || 'Collaborative Playlist'),
            description: typeof data.description === 'string' ? data.description : undefined,
            creatorId: String(data.creatorId || ''),
            creatorName: String(data.creatorName || 'Creator'),
            contextType: (data.contextType as 'post' | 'community') || 'community',
            currentTrackId: typeof data.currentTrackId === 'string' ? data.currentTrackId : undefined,
            isPlaying: Boolean(data.isPlaying),
            tracksCount: typeof data.tracksCount === 'number' ? data.tracksCount : 0,
            isPublic: Boolean(data.isPublic),
            createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
            updatedAtMs: data.updatedAt?.toMillis?.() ?? Date.now(),
          };
        })
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeSocialPlaylist(
  playlistId: string,
  onData: (playlist: SoundDeckPlaylist | null) => void
): Unsubscribe {
  const path = `social_playlists/${playlistId}`;
  return onSnapshot(
    doc(db, 'social_playlists', playlistId),
    (d) => {
      if (!d.exists()) {
        onData(null);
        return;
      }
      const data = d.data();
      onData({
        id: d.id,
        title: String(data.title || 'Collaborative Playlist'),
        description: typeof data.description === 'string' ? data.description : undefined,
        creatorId: String(data.creatorId || ''),
        creatorName: String(data.creatorName || 'Creator'),
        contextType: (data.contextType as 'post' | 'community') || 'community',
        currentTrackId: typeof data.currentTrackId === 'string' ? data.currentTrackId : undefined,
        isPlaying: Boolean(data.isPlaying),
        tracksCount: typeof data.tracksCount === 'number' ? data.tracksCount : 0,
        isPublic: Boolean(data.isPublic),
        createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
        updatedAtMs: data.updatedAt?.toMillis?.() ?? Date.now(),
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeSocialPlaylistTracks(
  playlistId: string,
  onData: (tracks: SoundDeckPlaylistTrack[]) => void
): Unsubscribe {
  const path = `social_playlists/${playlistId}/tracks`;
  const q = query(
    collection(db, 'social_playlists', playlistId, 'tracks'),
    where('isPublic', '==', true),
    limit(100)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: SoundDeckPlaylistTrack[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          playlistId: String(data.playlistId || playlistId),
          title: String(data.title || 'Untitled Track'),
          artistName: String(data.artistName || 'Artist'),
          genre: String(data.genre || 'Afrobeats'),
          style: (data.style as GlobalGrooveStyle) || 'afro',
          bpm: typeof data.bpm === 'number' ? data.bpm : 112,
          projectId: typeof data.projectId === 'string' ? data.projectId : undefined,
          addedById: String(data.addedById || ''),
          addedByName: String(data.addedByName || 'Member'),
          upvoterIds: Array.isArray(data.upvoterIds) ? data.upvoterIds.map(String) : [],
          upvotesCount: typeof data.upvotesCount === 'number' ? data.upvotesCount : 0,
          status: (data.status as SoundDeckPlaylistTrack['status']) || 'queued',
          isPublic: Boolean(data.isPublic),
          createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
          updatedAtMs: data.updatedAt?.toMillis?.() ?? Date.now(),
        };
      });
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

// -------------------------------------------------------------
// Studio Spaces: Persistent Audio-Only Community Rooms
// -------------------------------------------------------------

export type SoundDeckSpaceCategory = 'jam' | 'production' | 'listening' | 'dj' | 'talk' | 'collab';

export interface SoundDeckStudioSpace {
  id: string;
  title: string;
  topic: string;
  category: SoundDeckSpaceCategory;
  hostId: string;
  hostName: string;
  hostHandle: string;
  hostAvatar?: string;
  speakerIds: string[];
  speakersCount: number;
  listenersCount: number;
  handRaiseIds: string[];
  currentBpm?: number;
  grooveStyle?: GlobalGrooveStyle;
  isJamming?: boolean;
  isLive: boolean;
  isPublic: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export async function createStudioSpace(payload: {
  title: string;
  topic: string;
  category: SoundDeckSpaceCategory;
  hostId: string;
  hostName: string;
  hostHandle: string;
  hostAvatar?: string;
  currentBpm?: number;
  grooveStyle?: GlobalGrooveStyle;
}): Promise<string> {
  const path = 'studio_spaces';
  try {
    const safeAvatar = sanitizeSocialAvatar(payload.hostAvatar);
    const spaceData: Record<string, unknown> = {
      title: payload.title.trim().slice(0, 120) || 'Live Audio Space',
      topic: payload.topic.trim().slice(0, 240) || 'Live Jamming & Collaboration',
      category: payload.category || 'jam',
      hostId: payload.hostId,
      hostName: payload.hostName.trim().slice(0, 80) || 'Host',
      hostHandle: payload.hostHandle.trim().slice(0, 64) || '@host',
      speakerIds: [payload.hostId],
      speakersCount: 1,
      listenersCount: 1,
      handRaiseIds: [],
      currentBpm: typeof payload.currentBpm === 'number' ? Math.max(40, Math.min(240, payload.currentBpm)) : 120,
      grooveStyle: payload.grooveStyle || 'afro',
      isJamming: false,
      isLive: true,
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (safeAvatar) spaceData.hostAvatar = safeAvatar;

    const ref = await addDoc(collection(db, path), spaceData);
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function joinStudioSpace(spaceId: string, currentListenersCount: number): Promise<void> {
  const path = `studio_spaces/${spaceId}`;
  try {
    await updateDoc(doc(db, 'studio_spaces', spaceId), {
      listenersCount: Math.min(100000, Math.max(0, currentListenersCount + 1)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function leaveStudioSpace(
  spaceId: string,
  currentListenersCount: number,
  userId?: string,
  currentSpeakers?: string[]
): Promise<void> {
  const path = `studio_spaces/${spaceId}`;
  try {
    const patch: Record<string, unknown> = {
      listenersCount: Math.max(0, currentListenersCount - 1),
      updatedAt: serverTimestamp(),
    };
    if (userId && currentSpeakers && currentSpeakers.includes(userId)) {
      const remaining = currentSpeakers.filter((id) => id !== userId);
      patch.speakerIds = remaining.length > 0 ? remaining : [userId];
      patch.speakersCount = Math.max(1, remaining.length);
    }
    await updateDoc(doc(db, 'studio_spaces', spaceId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleRaiseHandStudioSpace(
  spaceId: string,
  userId: string,
  currentHandRaiseIds: string[]
): Promise<void> {
  const path = `studio_spaces/${spaceId}`;
  try {
    const isRaised = currentHandRaiseIds.includes(userId);
    const nextList = isRaised
      ? currentHandRaiseIds.filter((id) => id !== userId)
      : [...currentHandRaiseIds, userId].slice(0, 100);
    await updateDoc(doc(db, 'studio_spaces', spaceId), {
      handRaiseIds: nextList,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function promoteSpeakerStudioSpace(
  spaceId: string,
  speakerUserId: string,
  currentSpeakerIds: string[],
  currentHandRaiseIds: string[]
): Promise<void> {
  const path = `studio_spaces/${spaceId}`;
  try {
    if (currentSpeakerIds.includes(speakerUserId) || currentSpeakerIds.length >= 32) return;
    const nextSpeakers = [...currentSpeakerIds, speakerUserId];
    const nextHands = currentHandRaiseIds.filter((id) => id !== speakerUserId);
    await updateDoc(doc(db, 'studio_spaces', spaceId), {
      speakerIds: nextSpeakers,
      speakersCount: nextSpeakers.length,
      handRaiseIds: nextHands,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function demoteSpeakerStudioSpace(
  spaceId: string,
  speakerUserId: string,
  currentSpeakerIds: string[]
): Promise<void> {
  const path = `studio_spaces/${spaceId}`;
  try {
    const nextSpeakers = currentSpeakerIds.filter((id) => id !== speakerUserId);
    if (nextSpeakers.length === 0) return;
    await updateDoc(doc(db, 'studio_spaces', spaceId), {
      speakerIds: nextSpeakers,
      speakersCount: nextSpeakers.length,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleStudioSpaceJam(
  spaceId: string,
  isJamming: boolean,
  grooveStyle?: GlobalGrooveStyle,
  bpm?: number
): Promise<void> {
  const path = `studio_spaces/${spaceId}`;
  try {
    const patch: Record<string, unknown> = {
      isJamming,
      updatedAt: serverTimestamp(),
    };
    if (grooveStyle) patch.grooveStyle = grooveStyle;
    if (typeof bpm === 'number') patch.currentBpm = Math.max(40, Math.min(240, bpm));
    await updateDoc(doc(db, 'studio_spaces', spaceId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function endStudioSpace(spaceId: string): Promise<void> {
  const path = `studio_spaces/${spaceId}`;
  try {
    await updateDoc(doc(db, 'studio_spaces', spaceId), {
      isLive: false,
      isJamming: false,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeStudioSpaces(
  onData: (spaces: SoundDeckStudioSpace[]) => void
): Unsubscribe {
  const path = 'studio_spaces';
  const q = query(
    collection(db, path),
    where('isPublic', '==', true),
    limit(50)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: SoundDeckStudioSpace[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          title: String(data.title || 'Studio Space'),
          topic: String(data.topic || ''),
          category: (data.category as SoundDeckSpaceCategory) || 'jam',
          hostId: String(data.hostId || ''),
          hostName: String(data.hostName || 'Host'),
          hostHandle: String(data.hostHandle || '@host'),
          hostAvatar: typeof data.hostAvatar === 'string' ? data.hostAvatar : undefined,
          speakerIds: Array.isArray(data.speakerIds) ? data.speakerIds.map(String) : [],
          speakersCount: typeof data.speakersCount === 'number' ? data.speakersCount : 1,
          listenersCount: typeof data.listenersCount === 'number' ? data.listenersCount : 1,
          handRaiseIds: Array.isArray(data.handRaiseIds) ? data.handRaiseIds.map(String) : [],
          currentBpm: typeof data.currentBpm === 'number' ? data.currentBpm : 120,
          grooveStyle: (data.grooveStyle as GlobalGrooveStyle) || 'afro',
          isJamming: Boolean(data.isJamming),
          isLive: Boolean(data.isLive),
          isPublic: Boolean(data.isPublic),
          createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
          updatedAtMs: data.updatedAt?.toMillis?.() ?? Date.now(),
        };
      });
      rows.sort((a, b) => Number(b.isLive) - Number(a.isLive) || b.updatedAtMs - a.updatedAtMs);
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

// -------------------------------------------------------------
// Post & Reel Remover Management
// -------------------------------------------------------------

export function getLocalRemovedPostIds(): Set<string> {
  try {
    const raw = localStorage.getItem('sounddeck_removed_post_ids');
    if (!raw) return new Set();
    return new Set(JSON.parse(raw));
  } catch {
    return new Set();
  }
}

export function saveLocalRemovedPostIds(ids: string[]): void {
  try {
    const set = getLocalRemovedPostIds();
    ids.forEach((id) => set.add(id));
    localStorage.setItem('sounddeck_removed_post_ids', JSON.stringify(Array.from(set)));
  } catch {
    // ignore local storage errors
  }
}

export function restoreSoundDeckPostLocally(postId: string): void {
  try {
    const set = getLocalRemovedPostIds();
    set.delete(postId);
    localStorage.setItem('sounddeck_removed_post_ids', JSON.stringify(Array.from(set)));
  } catch {
    // ignore
  }
}

export async function bulkDeleteSoundDeckPosts(
  postIds: string[],
  onProgress?: (count: number, total: number) => void
): Promise<{ deletedIds: string[]; hiddenIds: string[] }> {
  const deletedIds: string[] = [];
  const hiddenIds: string[] = [];

  // Persist into localStorage so dismissed demo/seed and removed posts never reappear
  saveLocalRemovedPostIds(postIds);

  let processed = 0;
  for (const id of postIds) {
    if (!id.startsWith('seed_')) {
      try {
        await deleteDoc(doc(db, 'social_posts', id));
        deletedIds.push(id);
      } catch (e) {
        console.warn(`Could not delete post ${id} from Firestore, hiding locally:`, e);
        hiddenIds.push(id);
      }
    } else {
      hiddenIds.push(id);
    }
    processed += 1;
    onProgress?.(processed, postIds.length);
  }

  return { deletedIds, hiddenIds };
}

// -------------------------------------------------------------
// Instagram-Style Social Notifications (Firebase Synced)
// -------------------------------------------------------------

export type SoundDeckNotificationType =
  | 'follow'
  | 'comment'
  | 'like'
  | 'reaction'
  | 'duet'
  | 'mention';

export interface SoundDeckSocialNotification {
  id: string;
  recipientId: string;
  actorId: string;
  actorName: string;
  actorHandle: string;
  actorAvatar?: string;
  notifType: SoundDeckNotificationType;
  postId?: string;
  postTitle?: string;
  previewText?: string;
  emoji?: string;
  isRead: boolean;
  createdAtMs: number;
}

export async function createSoundDeckNotification(payload: {
  recipientId: string;
  actorId: string;
  actorName: string;
  actorHandle: string;
  actorAvatar?: string;
  notifType: SoundDeckNotificationType;
  postId?: string;
  postTitle?: string;
  previewText?: string;
  emoji?: string;
}): Promise<string | null> {
  const safeRecipient = payload.recipientId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const safeActor = payload.actorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!safeRecipient || !safeActor || safeRecipient === safeActor || safeRecipient.startsWith('seed_')) {
    return null;
  }

  const path = 'social_notifications';
  try {
    const safeAvatar = sanitizeSocialAvatar(payload.actorAvatar);
    const docData: Record<string, unknown> = {
      recipientId: safeRecipient,
      actorId: safeActor,
      actorName: payload.actorName.trim().slice(0, 80) || 'SoundDeck Creator',
      actorHandle: payload.actorHandle.trim().slice(0, 64) || '@creator',
      notifType: payload.notifType,
      isRead: false,
      createdAt: serverTimestamp(),
    };
    if (safeAvatar) docData.actorAvatar = safeAvatar;
    if (payload.postId && !payload.postId.startsWith('seed_')) {
      const cleanPostId = payload.postId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
      if (cleanPostId) docData.postId = cleanPostId;
    }
    if (payload.postTitle && payload.postTitle.trim()) {
      docData.postTitle = payload.postTitle.trim().slice(0, 140);
    }
    if (payload.previewText && payload.previewText.trim()) {
      docData.previewText = payload.previewText.trim().slice(0, 280);
    }
    if (payload.emoji && payload.emoji.trim()) {
      docData.emoji = payload.emoji.trim().slice(0, 16);
    }
    const ref = await addDoc(collection(db, path), docData);
    return ref.id;
  } catch (error) {
    console.warn('Could not dispatch social notification:', error);
    return null;
  }
}

export function subscribeMySocialNotifications(
  recipientId: string,
  onData: (items: SoundDeckSocialNotification[]) => void
): Unsubscribe {
  const path = 'social_notifications';
  const q = query(
    collection(db, path),
    where('recipientId', '==', recipientId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: SoundDeckSocialNotification[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            recipientId: String(data.recipientId || recipientId),
            actorId: String(data.actorId || ''),
            actorName: String(data.actorName || 'Member'),
            actorHandle: String(data.actorHandle || '@creator'),
            actorAvatar: typeof data.actorAvatar === 'string' ? data.actorAvatar : undefined,
            notifType: (data.notifType as SoundDeckNotificationType) || 'like',
            postId: typeof data.postId === 'string' ? data.postId : undefined,
            postTitle: typeof data.postTitle === 'string' ? data.postTitle : undefined,
            previewText: typeof data.previewText === 'string' ? data.previewText : undefined,
            emoji: typeof data.emoji === 'string' ? data.emoji : undefined,
            isRead: Boolean(data.isRead),
            createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function markSocialNotificationRead(notificationId: string): Promise<void> {
  if (!notificationId || notificationId.startsWith('seed_') || notificationId.startsWith('conn_')) {
    return;
  }
  const path = `social_notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'social_notifications', notificationId), {
      isRead: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markAllSocialNotificationsRead(
  items: SoundDeckSocialNotification[]
): Promise<void> {
  const unreadReal = items.filter(
    (n) => !n.isRead && !n.id.startsWith('seed_') && !n.id.startsWith('conn_')
  );
  if (unreadReal.length === 0) return;

  const batch = writeBatch(db);
  unreadReal.slice(0, 40).forEach((item) => {
    batch.update(doc(db, 'social_notifications', item.id), { isRead: true });
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'social_notifications');
  }
}


