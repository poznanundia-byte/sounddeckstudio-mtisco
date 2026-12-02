import React, { useState } from 'react';
import { Sparkles, Music, Play, Download, Save, Loader2, Disc3, Check } from 'lucide-react';
import { safeApiFetch } from '../../services/apiClient';
import {
  attachMediaElementToAnalyser,
  clearMasterPlaybackMetadata,
  ensureStudioAudioResumed,
  setMasterPlaybackMetadata,
} from '../../audio/studioAudio';

interface LyriaAiMusicGeneratorPanelProps {
  initialBpm?: number;
  initialGenre?: string;
  onSaveProject?: (title: string, audioUrl: string, lyrics: string) => Promise<void>;
}

export const LyriaAiMusicGeneratorPanel: React.FC<LyriaAiMusicGeneratorPanelProps> = ({
  initialBpm = 112,
  initialGenre = 'Afrobeats',
  onSaveProject,
}) => {
  const [prompt, setPrompt] = useState('Nocturnal Afrobeats groove with warm 808 bass, rhythmic percussion, and soulful vocal chops');
  const [mode, setMode] = useState<'clip' | 'pro'>('clip');
  const [genre, setGenre] = useState(initialGenre);
  const [mood, setMood] = useState('Uplifting and energetic');
  const [bpm, setBpm] = useState(initialBpm);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    audioDataUrl: string;
    lyrics: string;
    modelUsed: string;
  } | null>(null);
  const [saved, setSaved] = useState(false);

  const handleGenerateMusic = async () => {
    setLoading(true);
    setError(null);
    setSaved(false);
    try {
      const res = await safeApiFetch<{
        audioDataUrl?: string;
        lyrics?: string;
        modelUsed?: string;
        error?: string;
      }>('/api/gemini/music', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          mode,
          genre,
          mood,
          bpm,
        }),
      });

      if (!res.ok || !res.data?.audioDataUrl) {
        throw new Error(res.error || res.data?.error || 'Lyria music generation failed.');
      }

      setResult({
        audioDataUrl: res.data.audioDataUrl,
        lyrics: res.data.lyrics || '',
        modelUsed: res.data.modelUsed || (mode === 'pro' ? 'lyria-3-pro-preview' : 'lyria-3-clip-preview'),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate music track with Lyria.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveTrack = async () => {
    if (!result || !onSaveProject) return;
    try {
      await onSaveProject(`Lyria ${genre} (${bpm} BPM)`, result.audioDataUrl, result.lyrics);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
    } catch {
      setError('Could not save track to Firestore projects.');
    }
  };

  return (
    <div className="rounded-2xl bg-[#13161B] border border-amber-500/40 p-5 sm:p-6 space-y-5 shadow-xl">
      <div className="flex items-center justify-between gap-3 border-b border-[#232833] pb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500/20 to-purple-500/20 border border-amber-400/50 flex items-center justify-center text-amber-300">
            <Sparkles className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <h3 className="font-display text-base font-bold text-slate-100 flex items-center gap-2">
              <span>Lyria AI Music Generator</span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                {mode === 'pro' ? 'lyria-3-pro-preview' : 'lyria-3-clip-preview'}
              </span>
            </h3>
            <p className="text-xs text-slate-400">
              Generate 30s clips or full-length master tracks using Google&apos;s advanced Lyria models.
            </p>
          </div>
        </div>

        <div className="flex items-center rounded-lg bg-[#0B0D10] border border-[#232833] p-1 shrink-0">
          <button
            type="button"
            onClick={() => setMode('clip')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              mode === 'clip' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            30s Clip
          </button>
          <button
            type="button"
            onClick={() => setMode('pro')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              mode === 'pro' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Full-Length Pro
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-950/60 border border-red-800/80 text-xs text-red-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-slate-300">Genre / Style</label>
          <input
            type="text"
            value={genre}
            onChange={(e) => setGenre(e.target.value)}
            placeholder="Afrobeats, Gengetone, Amapiano..."
            className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-slate-300">Mood / Vibe</label>
          <input
            type="text"
            value={mood}
            onChange={(e) => setMood(e.target.value)}
            placeholder="Confident, melancholic, energetic..."
            className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-slate-300">Tempo (BPM)</label>
          <input
            type="number"
            min={40}
            max={240}
            value={bpm}
            onChange={(e) => setBpm(Number(e.target.value) || 112)}
            className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs font-mono text-slate-100 focus:outline-none focus:border-amber-500"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="block text-xs font-medium text-slate-300">Musical Prompt &amp; Instrumentation</label>
        <textarea
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Describe instruments, melodies, drums, and rhythm..."
          className="w-full p-3 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500"
        />
      </div>

      <button
        type="button"
        disabled={loading}
        onClick={handleGenerateMusic}
        className="w-full min-h-[46px] py-3 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-slate-950 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all shadow-lg shadow-amber-500/25 disabled:opacity-50"
      >
        {loading ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Composing with Lyria AI ({mode === 'pro' ? 'Full Pro Track' : '30s Clip'})...</span>
          </>
        ) : (
          <>
            <Disc3 className="w-4 h-4" />
            <span>Generate Lyria Music ({mode === 'pro' ? 'Pro Track' : '30s Clip'})</span>
          </>
        )}
      </button>

      {result && (
        <div className="p-4 rounded-2xl bg-[#0B0D10] border border-amber-500/40 space-y-4 animate-fade-in">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
              <Check className="w-4 h-4" />
              <span>Lyria Composition Successful ({result.modelUsed})</span>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={result.audioDataUrl}
                download={`lyria-${genre.toLowerCase()}-${bpm}bpm.mp3`}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#161A22] hover:bg-[#1E2430] border border-[#232833] text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-amber-400" />
                <span>Download</span>
              </a>
              {onSaveProject && (
                <button
                  type="button"
                  disabled={saved}
                  onClick={handleSaveTrack}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saved ? 'Saved to Vault!' : 'Save to Cloud'}</span>
                </button>
              )}
            </div>
          </div>

          <audio
            controls
            src={result.audioDataUrl}
            onPlay={(e) => {
              ensureStudioAudioResumed().catch(() => {});
              if (
                result.audioDataUrl.startsWith('data:') ||
                result.audioDataUrl.startsWith('blob:')
              ) {
                attachMediaElementToAnalyser(e.currentTarget);
              }
              setMasterPlaybackMetadata({
                artist: 'Lyria AI',
                title: `${genre} · ${bpm} BPM`,
                source: 'Lyria AI',
                isPlaying: true,
              });
            }}
            onPause={() => clearMasterPlaybackMetadata('Lyria AI')}
            onEnded={() => clearMasterPlaybackMetadata('Lyria AI')}
            className="w-full h-10 rounded-lg"
          />

          {result.lyrics && (
            <div className="space-y-1.5 pt-2 border-t border-[#1B2028]">
              <div className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <Music className="w-3.5 h-3.5 text-amber-400" />
                <span>Generated Lyrics &amp; Rhythmic Cadence:</span>
              </div>
              <div className="p-3 rounded-xl bg-[#13161B] border border-[#232833] text-xs font-mono text-slate-300 max-h-36 overflow-y-auto whitespace-pre-wrap leading-relaxed">
                {result.lyrics}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
