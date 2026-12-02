export interface GlobalSearchTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  durationSec: number;
  coverUrl: string;
  previewUrl: string;
  fullAudioUrl?: string;
  youtubeVideoId?: string;
  soundcloudPermalink?: string;
  soundcloudTrackId?: number;
  mdundoTrackId?: string;
  mdundoSongPageUrl?: string;
  playbackCount?: number;
  likesCount?: number;
  soundcloudUserUrl?: string;
  deezerTrackId?: string;
  itunesCollectionId?: number;
  releaseDate?: string;
  publishedLabel?: string;
  source: 'deezer' | 'itunes' | 'audius' | 'youtube' | 'soundcloud' | 'mdundo' | 'catalog';
  score: number;
}

export interface DiscoverAlbumItem {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
  releaseDate: string;
  releaseYear: string;
  trackCount: number;
  recordType: 'album' | 'ep' | 'single';
  genre?: string;
  deezerAlbumId?: string;
  itunesCollectionId?: number;
  source: 'deezer' | 'itunes';
  isNewRelease?: boolean;
  score: number;
}

export interface DiscoverNewReleaseItem {
  id: string;
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  releaseDate: string;
  releaseLabel: string;
  kind: 'single' | 'ep' | 'album' | 'track';
  durationSec?: number;
  previewUrl?: string;
  fullAudioUrl?: string;
  youtubeVideoId?: string;
  mdundoTrackId?: string;
  deezerAlbumId?: string;
  itunesCollectionId?: number;
  trackRef?: GlobalSearchTrack;
  albumRef?: DiscoverAlbumItem;
}

export interface DiscoverArtistItem {
  id: string;
  name: string;
  pictureUrl: string;
  fans?: number;
  albumCount?: number;
  deezerArtistId?: string;
  soundcloudId?: number;
  source: 'deezer' | 'soundcloud' | 'catalog';
}

export interface LibraryFolder {
  id: string;
  name: string;
  createdAt: number;
}

export interface OfflineLibraryTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  durationSec: number;
  coverUrl: string;
  downloadedAt: string;
  savedAtMs?: number;
  source: string;
  previewUrl?: string;
  fullAudioUrl?: string;
  youtubeVideoId?: string;
  soundcloudPermalink?: string;
  soundcloudTrackId?: number;
  mdundoTrackId?: string;
  mdundoSongPageUrl?: string;
  hasLocalBlob?: boolean;
  fileSizeBytes?: number;
  mimeType?: string;
  format?: string;
  folderId?: string;
  folderName?: string;
  isStarred?: boolean;
}

export type RepeatMode = 'off' | 'all' | 'one';

export interface SoundCloudArtistProfile {
  id: number;
  username: string;
  fullName: string;
  city: string;
  country: string;
  followersCount: number;
  trackCount: number;
  permalinkUrl: string;
  avatarUrl: string;
  verified: boolean;
}

export interface YoutubeMatchItem {
  videoId: string;
  title: string;
  channel: string;
  durationLabel: string;
  views: string;
  thumbnailUrl: string;
  category?: 'music_video' | 'lyrics_video' | 'audio';
  publishedTimeText?: string;
  publishedAtIso?: string;
}

export interface PersistentPlayerState {
  track: GlobalSearchTrack;
  mode: 'preview' | 'full';
  youtubeVersions: YoutubeMatchItem[];
  activeYoutubeVideoId: string | null;
  activeSoundCloudPermalink?: string | null;
  activeStreamProvider?: 'audio' | 'youtube' | 'soundcloud';
  loadingFullStream: boolean;
  queue?: GlobalSearchTrack[];
  queueIndex?: number;
  queueLabel?: string;
  playNonce?: number;
}
