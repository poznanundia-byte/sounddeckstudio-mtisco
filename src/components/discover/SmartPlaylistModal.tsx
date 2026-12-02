import React, { useState } from 'react';
import {
  Sparkles,
  X,
  Play,
  Loader2,
  Music,
  Sliders,
  CheckCircle2,
  ListMusic,
  Radio,
  Cpu,
} from 'lucide-react';
import { safeApiFetch } from '../../services/apiClient';
import { type GlobalSearchTrack } from '../../types/discoverPlayer';

interface SmartPlaylistModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPlayQueue: (tracks: GlobalSearchTrack[], title: string) => void;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

interface GeneratedSmartPlaylist {
  playlistTitle: string;
  description: string;
  curationVibe: string;
  averageBpm: number;
  tracks: Array<{
    title: string;
    artist: string;
    bpm: number;
    musicalKey: string;
    genre: string;
    reason: string;
  }>;
}

export const SmartPlaylistModal: React.FC<SmartPlaylistModalProps> = ({
  isOpen,
  onClose,
  onPlayQueue,
  onNotify,
  onError,
}) => {
  const [prompt, setPrompt] = useState('Late night African groove with bouncy log drums & warm rhodes chords');
  const [genre, setGenre] = useState('Amapiano / Afrobeats');
  const [targetBpm, setTargetBpm] = useState(112);
  const [mood, setMood] = useState('Energetic & Uplifting');
  const [loading, setLoading] = useState(false);
  const [playlist, setPlaylist] = useState<GeneratedSmartPlaylist | null>(null);

  if (!isOpen) return null;

  const handleGenerate = async () => {
    setLoading(true);
    try {
      const res = await safeApiFetch<GeneratedSmartPlaylist>('/api/gemini/smart-playlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          genre,
          targetBpm,
          mood,
          libraryHistory: ['Time - Toxic Lyrikali', 'Water - Tyla', 'Last Last - Burna Boy', 'Amapiano Bounce - Producer Kit'],
        }),
      });

      if (res.ok && res.data) {
        setPlaylist(res.data);
        onNotify?.(`Generated Smart Playlist: "${res.data.playlistTitle}"!`);
      } else {
        throw new Error(res.error || 'Failed to generate smart playlist');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI playlist generation failed';
      onError?.(msg);
    } finally {
      setLoading(false);
    }
  };

  const handlePlayAll = () => {
    if (!playlist || !playlist.tracks.length) return;
    const globalTracks: GlobalSearchTrack[] = playlist.tracks.map((t, idx) => ({
      id: `smart_pl_${idx}_${Date.now()}`,
      title: t.title,
      artist: t.artist,
      album: playlist.playlistTitle,
      genre: t.genre,
      durationSec: 195,
      coverUrl: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=300&auto=format&fit=crop&q=80',
      previewUrl: '',
      source: 'catalog',
      score: 100,
    }));
    onPlayQueue(globalTracks, playlist.playlistTitle);
    onNotify?.(`Playing "${playlist.playlistTitle}" queue!`);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn">
      <div className="w-full max-w-2xl rounded-2xl bg-[#13161B] border border-amber-500/40 shadow-2xl shadow-amber-950/50 overflow-hidden flex flex-col">
        {/* Header */}
        <div className="p-5 border-b border-[#232833] flex items-center justify-between bg-gradient-to-r from-amber-500/15 via-[#13161B] to-[#13161B]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
              <Sparkles className="w-5 h-5 animate-pulse" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold text-slate-100 flex items-center gap-2 truncate">
                <span>Gemini AI Smart Playlist Generator</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">
                  Gemini AI
                </span>
              </h3>
              <p className="text-xs text-slate-400 truncate">
                Instantly curates genre-specific, tempo-matched, and mood-based playlists from your library &amp; history.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] rounded-xl text-slate-400 hover:text-slate-100 hover:bg-[#1B2028] flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 space-y-4 overflow-y-auto max-h-[75vh]">
          {/* Prompt & Inputs */}
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">
                Describe your desired vibe or project mood:
              </label>
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="e.g. Late night African groove with bouncy log drums"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0B0D10] border border-[#2A313E] text-slate-100 text-xs sm:text-sm font-medium focus:border-amber-500 outline-none transition-colors"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-300">Genre Preference</label>
                <select
                  value={genre}
                  onChange={(e) => setGenre(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-lg bg-[#0B0D10] border border-[#2A313E] text-slate-200 text-xs outline-none"
                >
                  <option value="Amapiano / Afrobeats">Amapiano / Afrobeats</option>
                  <option value="House / Electronic">House / Electronic</option>
                  <option value="Trap / Hip Hop">Trap / Hip Hop</option>
                  <option value="Lofi / Chill">Lofi / Chill</option>
                  <option value="Pop / Commercial">Pop / Commercial</option>
                  <option value="Gospel / Worship">Gospel / Worship</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-300">
                  Target BPM: <strong className="text-amber-300">{targetBpm}</strong>
                </label>
                <input
                  type="range"
                  min="60"
                  max="180"
                  value={targetBpm}
                  onChange={(e) => setTargetBpm(Number(e.target.value))}
                  className="w-full accent-amber-500 mt-2"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-300">Mood</label>
                <select
                  value={mood}
                  onChange={(e) => setMood(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-lg bg-[#0B0D10] border border-[#2A313E] text-slate-200 text-xs outline-none"
                >
                  <option value="Energetic & Uplifting">Energetic &amp; Uplifting</option>
                  <option value="Chill & Relaxing">Chill &amp; Relaxing</option>
                  <option value="Dark & Gritty">Dark &amp; Gritty</option>
                  <option value="Emotional & Melodic">Emotional &amp; Melodic</option>
                  <option value="Focus & Study">Focus &amp; Study</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleGenerate()}
              disabled={loading}
              className="w-full min-h-[46px] px-4 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors shadow-lg shadow-amber-500/20 disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>Gemini AI is analyzing library &amp; composing playlist...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>Generate AI Smart Playlist</span>
                </>
              )}
            </button>
          </div>

          {/* Generated Playlist Result */}
          {playlist && (
            <div className="p-4 rounded-xl bg-[#0B0D10] border border-amber-500/40 space-y-4 animate-fadeIn">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#232833] pb-3">
                <div className="space-y-0.5">
                  <h4 className="font-display text-base font-bold text-slate-100 flex items-center gap-2">
                    <ListMusic className="w-4 h-4 text-amber-400" />
                    <span>{playlist.playlistTitle}</span>
                  </h4>
                  <p className="text-xs text-slate-300 leading-relaxed">{playlist.description}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] font-mono px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300">
                    ~{playlist.averageBpm} BPM · {playlist.tracks.length} Tracks
                  </span>
                  <button
                    type="button"
                    onClick={handlePlayAll}
                    className="min-h-[38px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 transition-colors shadow-md shadow-amber-500/20"
                  >
                    <Play className="w-3.5 h-3.5 fill-slate-950" />
                    <span>Play Queue</span>
                  </button>
                </div>
              </div>

              {/* Track List */}
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {playlist.tracks.map((t, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl bg-[#13161B] border border-[#232833] flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-5 text-center font-mono text-slate-500 shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-semibold text-slate-100 truncate">{t.title}</div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {t.artist} · <span className="text-amber-300">{t.musicalKey}</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#0B0D10] border border-[#232833] text-amber-300">
                        {t.bpm} BPM
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[#232833] bg-[#0B0D10] flex items-center justify-between text-xs text-slate-400">
          <span>Powered by Gemini 4 Hydrogen AI Curation</span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 py-2 rounded-xl bg-[#1B2028] hover:bg-[#252B36] text-slate-200 text-xs font-medium transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
