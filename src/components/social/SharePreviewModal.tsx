import { useEffect, useRef, useState } from 'react';
import {
  X,
  Send,
  Download,
  Image as ImageIcon,
  Music2,
  Sparkles,
  Upload,
  Check,
  Disc3,
  Globe,
} from 'lucide-react';
import { STUDIO_IMAGES } from '../../assets/studioAssets';

export type SharePreviewPlatform =
  | 'instagram'
  | 'tiktok'
  | 'whatsapp'
  | 'facebook'
  | 'youtube';

export interface SharePreviewDraft {
  projectId?: string;
  trackTitle: string;
  artistName: string;
  genre: string;
  bpm: number;
  musicalKey?: string;
  timeSignature?: string;
  category?: string;
  kitName?: string;
  platform: SharePreviewPlatform;
  headline: string;
  caption: string;
  coverArtUrl: string;
  coverLabel: string;
  source: 'project' | 'composer';
}

export const STUDIO_COVER_PRESETS: Array<{
  id: string;
  label: string;
  url: string;
}> = [
  { id: 'afro', label: 'Afro Gold', url: STUDIO_IMAGES.coverAfro },
  { id: 'synth', label: 'Synth Dusk', url: STUDIO_IMAGES.coverSynth },
  { id: 'club', label: 'Club Neon', url: STUDIO_IMAGES.coverClub },
  { id: 'vinyl', label: 'Vinyl Deck', url: STUDIO_IMAGES.djDeckVinyl },
  { id: 'studio', label: 'Console', url: STUDIO_IMAGES.heroBackdrop },
];

export function pickCoverArtForGenre(genre?: string): { url: string; label: string } {
  const g = (genre || '').toLowerCase();
  if (g.includes('synth') || g.includes('pop') || g.includes('electro') || g.includes('ambient')) {
    return { url: STUDIO_IMAGES.coverSynth, label: 'Synth Dusk' };
  }
  if (g.includes('house') || g.includes('club') || g.includes('techno') || g.includes('edm')) {
    return { url: STUDIO_IMAGES.coverClub, label: 'Club Neon' };
  }
  if (g.includes('trap') || g.includes('hip') || g.includes('dj') || g.includes('drill')) {
    return { url: STUDIO_IMAGES.djDeckVinyl, label: 'Vinyl Deck' };
  }
  return { url: STUDIO_IMAGES.coverAfro, label: 'Afro Gold' };
}

const PLATFORM_LABELS: Array<{ id: SharePreviewPlatform; label: string }> = [
  { id: 'instagram', label: 'Instagram' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'youtube', label: 'YouTube' },
];

interface SharePreviewModalProps {
  draft: SharePreviewDraft | null;
  publishing: boolean;
  connectedAppCount: number;
  autoPostEnabled: boolean;
  onClose: () => void;
  onConfirmPublish: (finalDraft: SharePreviewDraft) => Promise<void> | void;
  onNotify?: (msg: string) => void;
}

export function SharePreviewModal({
  draft,
  publishing,
  connectedAppCount,
  autoPostEnabled,
  onClose,
  onConfirmPublish,
  onNotify,
}: SharePreviewModalProps) {
  const [localDraft, setLocalDraft] = useState<SharePreviewDraft | null>(draft);
  const [exportingPng, setExportingPng] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setLocalDraft(draft);
  }, [draft]);

  useEffect(() => {
    if (!draft) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !publishing) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [draft, onClose, publishing]);

  if (!draft || !localDraft) return null;

  const cleanGenreTag = localDraft.genre.replace(/[^a-zA-Z0-9]/g, '') || 'Afrobeat';
  const quickHashtags = [
    '#SoundDeckStudio',
    '#NewMusic',
    `#${cleanGenreTag}`,
    `#${localDraft.bpm}BPM`,
  ];

  const handleAppendTag = (tag: string) => {
    setLocalDraft((prev) => {
      if (!prev) return prev;
      if (prev.caption.includes(tag)) return prev;
      const spacer = prev.caption.trim().length > 0 ? ' ' : '';
      return {
        ...prev,
        caption: `${prev.caption.trimEnd()}${spacer}${tag}`.slice(0, 2200),
      };
    });
  };

  const handleUploadCover = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify?.('Please select an image file for the cover art.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLocalDraft((prev) =>
          prev
            ? {
                ...prev,
                coverArtUrl: reader.result as string,
                coverLabel: file.name.slice(0, 24),
              }
            : prev
        );
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleExportCardPng = async () => {
    setExportingPng(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1350;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Dark studio base
      ctx.fillStyle = '#0B0D10';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Draw cover art across top 760px
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          const targetW = canvas.width;
          const targetH = 760;
          const imgRatio = img.width / Math.max(1, img.height);
          const targetRatio = targetW / targetH;
          let sx = 0;
          let sy = 0;
          let sw = img.width;
          let sh = img.height;
          if (imgRatio > targetRatio) {
            sw = img.height * targetRatio;
            sx = (img.width - sw) / 2;
          } else {
            sh = img.width / targetRatio;
            sy = (img.height - sh) / 2;
          }
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
          resolve();
        };
        img.onerror = () => resolve();
        img.src = localDraft.coverArtUrl;
      });

      // Editorial gradient fade into bottom metadata card
      const fadeGrad = ctx.createLinearGradient(0, 320, 0, 820);
      fadeGrad.addColorStop(0, 'rgba(11, 13, 16, 0.15)');
      fadeGrad.addColorStop(0.75, 'rgba(11, 13, 16, 0.88)');
      fadeGrad.addColorStop(1, '#0B0D10');
      ctx.fillStyle = fadeGrad;
      ctx.fillRect(0, 320, canvas.width, 520);

      // Header tag
      ctx.fillStyle = 'rgba(11, 13, 16, 0.78)';
      ctx.fillRect(54, 48, 430, 48);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.65)';
      ctx.lineWidth = 2;
      ctx.strokeRect(54, 48, 430, 48);
      ctx.fillStyle = '#F59E0B';
      ctx.font = 'bold 22px monospace';
      ctx.fillText(
        `SOUNDDECK · ${localDraft.platform.toUpperCase()}`,
        76,
        80
      );

      // Track title & artist
      ctx.fillStyle = '#F59E0B';
      ctx.font = 'bold 28px monospace';
      ctx.fillText(
        `${localDraft.genre.toUpperCase()} · ${localDraft.bpm} BPM${
          localDraft.musicalKey ? ` · ${localDraft.musicalKey.toUpperCase()}` : ''
        }`,
        56,
        740
      );

      ctx.fillStyle = '#F8FAFC';
      ctx.font = 'bold 54px sans-serif';
      ctx.fillText(localDraft.trackTitle.slice(0, 32), 56, 808);

      ctx.fillStyle = '#CBD5E1';
      ctx.font = '600 28px sans-serif';
      ctx.fillText(`by ${localDraft.artistName}`, 56, 854);

      // Headline
      ctx.fillStyle = '#FDE68A';
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText(localDraft.headline.slice(0, 46), 56, 934);

      // Wrap caption lines
      ctx.fillStyle = '#94A3B8';
      ctx.font = '26px sans-serif';
      const words = localDraft.caption.replace(/\n+/g, ' ').split(' ');
      let line = '';
      let y = 990;
      for (const word of words) {
        const testLine = line ? `${line} ${word}` : word;
        if (ctx.measureText(testLine).width > 968) {
          ctx.fillText(line, 56, y);
          line = word;
          y += 40;
          if (y > 1230) break;
        } else {
          line = testLine;
        }
      }
      if (line && y <= 1230) {
        ctx.fillText(line, 56, y);
      }

      // Footer waveform accent
      for (let i = 0; i < 36; i++) {
        const h = 14 + Math.abs(Math.sin(i * 0.55)) * 34;
        ctx.fillStyle = i % 3 === 0 ? '#F59E0B' : '#334155';
        ctx.fillRect(56 + i * 27, 1298 - h, 14, h);
      }

      canvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `sounddeck-${localDraft.trackTitle
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')}-share-card.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
        onNotify?.(`Exported Share Preview card for "${localDraft.trackTitle}".`);
      }, 'image/png');
    } finally {
      setExportingPng(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Share Preview"
    >
      <div className="w-full max-w-4xl rounded-2xl bg-[#13161B] border border-[#2A313E] shadow-2xl overflow-hidden my-auto">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#232833] bg-[#0B0D10]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display text-base font-semibold text-slate-100">
                Share Preview
              </h3>
              <p className="text-[11px] text-slate-400">
                Review your rendered track card, cover art, metadata, and caption before publishing.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={publishing}
            aria-label="Close Share Preview"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#1B2028] transition-colors disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body: Rendered Card Preview + Caption & Metadata Editor */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 p-5 max-h-[82vh] overflow-y-auto">
          {/* Left: Rendered Share Card */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 text-amber-400" />
                <span>Rendered Share Card</span>
              </span>
              <span className="font-mono text-[10px] uppercase text-amber-400">
                {localDraft.platform} Format
              </span>
            </div>

            {/* Rendered Card Surface */}
            <div className="rounded-2xl overflow-hidden bg-[#0B0D10] border border-[#2A313E] shadow-xl">
              {/* Cover Art Hero */}
              <div className="relative h-56 w-full overflow-hidden bg-[#101318]">
                <img
                  src={localDraft.coverArtUrl}
                  alt={`${localDraft.trackTitle} cover art`}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D10] via-[#0B0D10]/45 to-black/30" />

                {/* Top Overlay Row */}
                <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                  <span className="px-2.5 py-1 rounded bg-black/75 border border-amber-500/40 text-[10px] font-mono uppercase text-amber-300 backdrop-blur-sm">
                    SoundDeck · {localDraft.platform}
                  </span>
                  <span className="px-2 py-1 rounded bg-black/75 border border-white/10 text-[10px] font-mono text-slate-200 backdrop-blur-sm">
                    {localDraft.bpm} BPM
                  </span>
                </div>

                {/* Track Title & Artist on Cover */}
                <div className="absolute bottom-3 left-3.5 right-3.5 space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-amber-400">
                    <Disc3 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{localDraft.genre}</span>
                    {localDraft.musicalKey && (
                      <>
                        <span className="text-slate-500">·</span>
                        <span>{localDraft.musicalKey}</span>
                      </>
                    )}
                  </div>
                  <h4 className="font-display text-lg font-bold text-white leading-tight truncate">
                    {localDraft.trackTitle || 'Untitled Track'}
                  </h4>
                  <p className="text-xs text-slate-300 truncate">
                    {localDraft.artistName}
                  </p>
                </div>
              </div>

              {/* Track Metadata Strip */}
              <div className="grid grid-cols-3 divide-x divide-[#1E242E] border-y border-[#1E242E] bg-[#101318] text-center">
                <div className="py-2 px-2">
                  <div className="text-[9px] font-mono uppercase text-slate-500">Tempo</div>
                  <div className="text-xs font-mono font-semibold text-amber-300">
                    {localDraft.bpm} BPM
                  </div>
                </div>
                <div className="py-2 px-2">
                  <div className="text-[9px] font-mono uppercase text-slate-500">Key</div>
                  <div className="text-xs font-mono font-semibold text-slate-200 truncate">
                    {localDraft.musicalKey || 'A minor'}
                  </div>
                </div>
                <div className="py-2 px-2">
                  <div className="text-[9px] font-mono uppercase text-slate-500">Type</div>
                  <div className="text-xs font-mono font-semibold text-emerald-300 uppercase truncate">
                    {localDraft.category || 'Song'}
                  </div>
                </div>
              </div>

              {/* Rendered Caption Preview */}
              <div className="p-3.5 space-y-2 bg-[#0B0D10]">
                <div className="text-xs font-semibold text-slate-100 leading-snug">
                  {localDraft.headline || 'New studio release'}
                </div>
                <p className="text-[11px] text-slate-300 whitespace-pre-wrap leading-relaxed max-h-28 overflow-y-auto">
                  {localDraft.caption || 'No caption added yet.'}
                </p>
                <div className="pt-2 border-t border-[#181D26] flex items-center justify-between text-[10px] font-mono text-slate-500">
                  <span className="flex items-center gap-1 text-amber-400/90">
                    <Music2 className="w-3 h-3" />
                    <span>{localDraft.kitName || 'SoundDeck Studio'}</span>
                  </span>
                  <span>{localDraft.timeSignature || '4/4'}</span>
                </div>
              </div>
            </div>

            {/* Cover Art Selector */}
            <div className="p-3 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-300">Cover Art</span>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-amber-400 hover:text-amber-300 font-medium flex items-center gap-1"
                >
                  <Upload className="w-3 h-3" />
                  <span>Upload Image</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadCover}
                  className="hidden"
                />
              </div>

              <div className="grid grid-cols-5 gap-1.5">
                {STUDIO_COVER_PRESETS.map((preset) => {
                  const selected = localDraft.coverArtUrl === preset.url;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        setLocalDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                coverArtUrl: preset.url,
                                coverLabel: preset.label,
                              }
                            : prev
                        )
                      }
                      title={preset.label}
                      className={`relative rounded-lg overflow-hidden border transition-all aspect-square ${
                        selected
                          ? 'border-amber-400 ring-2 ring-amber-500/40'
                          : 'border-[#232833] opacity-75 hover:opacity-100'
                      }`}
                    >
                      <img
                        src={preset.url}
                        alt={preset.label}
                        className="w-full h-full object-cover"
                      />
                      {selected && (
                        <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center">
                          <Check className="w-2.5 h-2.5" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right: Metadata & Custom Text Caption Editor */}
          <div className="lg:col-span-7 flex flex-col justify-between space-y-4">
            <div className="space-y-4">
              {/* Target Platform Selector */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">
                  Target Publication Channel
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {PLATFORM_LABELS.map((plat) => (
                    <button
                      key={plat.id}
                      type="button"
                      onClick={() =>
                        setLocalDraft((prev) =>
                          prev ? { ...prev, platform: plat.id } : prev
                        )
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        localDraft.platform === plat.id
                          ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
                          : 'bg-[#0B0D10] text-slate-300 border-[#232833] hover:border-[#3A4354]'
                      }`}
                    >
                      {plat.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Track Metadata Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-[#0B0D10] border border-[#232833]">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Track Title
                  </label>
                  <input
                    type="text"
                    value={localDraft.trackTitle}
                    onChange={(e) =>
                      setLocalDraft((prev) =>
                        prev ? { ...prev, trackTitle: e.target.value } : prev
                      )
                    }
                    maxLength={120}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    BPM
                  </label>
                  <input
                    type="number"
                    min={40}
                    max={240}
                    value={localDraft.bpm}
                    onChange={(e) =>
                      setLocalDraft((prev) =>
                        prev
                          ? {
                              ...prev,
                              bpm: Math.max(40, Math.min(240, Number(e.target.value) || 112)),
                            }
                          : prev
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#13161B] border border-[#232833] text-xs font-mono text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Genre
                  </label>
                  <input
                    type="text"
                    value={localDraft.genre}
                    onChange={(e) =>
                      setLocalDraft((prev) =>
                        prev ? { ...prev, genre: e.target.value } : prev
                      )
                    }
                    maxLength={60}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Musical Key
                  </label>
                  <input
                    type="text"
                    value={localDraft.musicalKey || ''}
                    onChange={(e) =>
                      setLocalDraft((prev) =>
                        prev ? { ...prev, musicalKey: e.target.value } : prev
                      )
                    }
                    placeholder="e.g. F# minor"
                    maxLength={32}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Artist / Creator
                  </label>
                  <input
                    type="text"
                    value={localDraft.artistName}
                    onChange={(e) =>
                      setLocalDraft((prev) =>
                        prev ? { ...prev, artistName: e.target.value } : prev
                      )
                    }
                    maxLength={80}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              {/* Post Headline */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Post Headline
                </label>
                <input
                  type="text"
                  value={localDraft.headline}
                  onChange={(e) =>
                    setLocalDraft((prev) =>
                      prev ? { ...prev, headline: e.target.value } : prev
                    )
                  }
                  maxLength={140}
                  placeholder="Write a hook headline for your release..."
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              {/* Custom Text Caption */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label className="font-medium text-slate-300">
                    Custom Text Caption
                  </label>
                  <span className="font-mono text-[11px] text-slate-500">
                    {localDraft.caption.length} / 2200
                  </span>
                </div>
                <textarea
                  rows={5}
                  value={localDraft.caption}
                  onChange={(e) =>
                    setLocalDraft((prev) =>
                      prev ? { ...prev, caption: e.target.value } : prev
                    )
                  }
                  maxLength={2200}
                  placeholder="Write your custom release caption, story behind the track, or call-to-action..."
                  className="w-full px-3 py-2.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-sm text-slate-100 leading-relaxed focus:outline-none focus:border-amber-500"
                />

                {/* Quick Hashtag Chips */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] text-slate-500 mr-1">Add tags:</span>
                  {quickHashtags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handleAppendTag(tag)}
                      className="px-2 py-0.5 rounded bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-[11px] font-mono text-amber-300 transition-colors"
                    >
                      + {tag}
                    </button>
                  ))}
                </div>
              </div>

              {/* Distribution Summary */}
              <div className="p-3 rounded-xl bg-[#0B0D10] border border-[#232833] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-emerald-400" />
                  <span>
                    Publishes to <strong className="text-slate-100">Social Hub Feed</strong>
                    {connectedAppCount > 0
                      ? ` + ${connectedAppCount} connected app(s)`
                      : ''}
                    {autoPostEnabled ? ' + Auto-Post Webhook' : ''}
                  </span>
                </span>
                <span className="font-mono text-amber-400">Ready to Publish</span>
              </div>
            </div>

            {/* Footer Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-[#232833]">
              <button
                type="button"
                onClick={handleExportCardPng}
                disabled={exportingPng || publishing}
                className="px-3.5 py-2 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-slate-100 flex items-center gap-1.5 transition-colors disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5 text-amber-400" />
                <span>{exportingPng ? 'Rendering PNG...' : 'Export Card (.PNG)'}</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={publishing}
                  className="px-4 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-300 transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void onConfirmPublish(localDraft)}
                  disabled={publishing}
                  className="px-5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{publishing ? 'Publishing...' : 'Confirm & Publish'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
