import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Compass,
  Folder,
  FolderOpen,
  Headphones,
  ListMusic,
  Mic2,
  Play,
  Plus,
  Repeat,
  Search,
  Sparkles,
  Square,
  Star,
  Upload,
} from 'lucide-react';
import {
  CAMELOT_WHEEL_SEGMENTS,
  formatDjTime,
  getHarmonicRelation,
  SAMPLER_DROP_PADS,
  stepCamelotKey,
  type DeckId,
  type DjCrateTrack,
  type SamplerDropId,
  type SideviewTabId,
} from '../../audio/virtualDjEngine';

export interface SidelistItem {
  id: string;
  track: DjCrateTrack;
}

export interface KaraokeSingerEntry {
  id: string;
  singerName: string;
  trackTitle: string;
  keyShift: number;
}

interface VdjBrowserAndSideviewProps {
  tracks: DjCrateTrack[];
  loadedDeckATrackId: string | null;
  loadedDeckBTrackId: string | null;
  activeReferenceKey: string;
  activeDeckBpm: number;
  activeDeckPlayingPosSec: number;
  sideviewTab: SideviewTabId;
  sidelist: SidelistItem[];
  automixActive: boolean;
  automixBeats: 8 | 16;
  automixBassSwap: boolean;
  samplerVolume: number;
  auditioningTrackId: string | null;
  loadingTrackId: string | null;
  onChangeSideviewTab: (tab: SideviewTabId) => void;
  onLoadTrackToDeck: (deckId: DeckId, track: DjCrateTrack) => void;
  onLoadTrackRemixVariant: (
    deckId: DeckId,
    track: DjCrateTrack,
    variant: 'acapella' | 'instrumental' | 'drums_bass' | 'full'
  ) => void;
  onUploadLocalFiles: (files: FileList) => void;
  onToggleAuditionTrack: (track: DjCrateTrack) => void;
  onUpdateTrackMeta: (trackId: string, patch: Partial<DjCrateTrack>) => void;
  onAddToSidelist: (track: DjCrateTrack) => void;
  onRemoveFromSidelist: (itemId: string) => void;
  onTriggerAutomix: (direction: 'AtoB' | 'BtoA') => void;
  onChangeAutomixBeats: (beats: 8 | 16) => void;
  onChangeAutomixBassSwap: (enabled: boolean) => void;
  onTriggerSampler: (dropId: SamplerDropId) => void;
  onChangeSamplerVolume: (vol: number) => void;
  onKaraokeVocalMute: (deckId: DeckId) => void;
  onKaraokeKeyShift: (deckId: DeckId, nextKey: string) => void;
}

type FolderFilterId = 'all' | 'afro' | 'club' | 'african' | 'offline' | 'cloudlist' | 'local';
type SortField = 'title' | 'artist' | 'bpm' | 'key' | 'length';

export function VdjBrowserAndSideview({
  tracks,
  loadedDeckATrackId,
  loadedDeckBTrackId,
  activeReferenceKey,
  activeDeckBpm,
  activeDeckPlayingPosSec,
  sideviewTab,
  sidelist,
  automixActive,
  automixBeats,
  automixBassSwap,
  samplerVolume,
  auditioningTrackId,
  loadingTrackId,
  onChangeSideviewTab,
  onLoadTrackToDeck,
  onLoadTrackRemixVariant,
  onUploadLocalFiles,
  onToggleAuditionTrack,
  onUpdateTrackMeta,
  onAddToSidelist,
  onRemoveFromSidelist,
  onTriggerAutomix,
  onChangeAutomixBeats,
  onChangeAutomixBassSwap,
  onTriggerSampler,
  onChangeSamplerVolume,
  onKaraokeVocalMute,
  onKaraokeKeyShift,
}: VdjBrowserAndSideviewProps) {
  const [folderFilter, setFolderFilter] = useState<FolderFilterId>('all');
  const [expandedRoot, setExpandedRoot] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyHarmonic, setOnlyHarmonic] = useState(false);
  const [sortField, setSortField] = useState<SortField>('title');
  const [sortAsc, setSortAsc] = useState(true);
  const [selectedTrackId, setSelectedTrackId] = useState<string>(tracks[0]?.id || '');

  // Karaoke singer rotation local state
  const [karaokeSinger, setKaraokeSinger] = useState('');
  const [karaokeQueue, setKaraokeQueue] = useState<KaraokeSingerEntry[]>([
    { id: 'k1', singerName: 'Maya', trackTitle: 'Toxic Lyrikali (Extended Club Edit)', keyShift: 0 },
  ]);

  const folderDefs: { id: FolderFilterId; label: string; count: number }[] = useMemo(
    () => [
      { id: 'all', label: 'All Music Library', count: tracks.length },
      { id: 'afro', label: 'Afro-Fusion & Amapiano', count: tracks.filter((t) => t.folder === 'afro').length },
      { id: 'club', label: 'Club, House & Garage', count: tracks.filter((t) => t.folder === 'club').length },
      { id: 'african', label: 'African Sound Vault', count: tracks.filter((t) => t.folder === 'african').length },
      { id: 'offline', label: 'Offline Saved Songs', count: tracks.filter((t) => t.folder === 'offline').length },
      { id: 'cloudlist', label: 'CloudLists (Global)', count: tracks.filter((t) => t.folder === 'cloudlist').length },
      { id: 'local', label: 'Local / Uploaded', count: tracks.filter((t) => t.folder === 'local').length },
    ],
    [tracks]
  );

  const filteredTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = tracks.filter((tr) => {
      if (folderFilter !== 'all' && tr.folder !== folderFilter) return false;
      if (onlyHarmonic && !getHarmonicRelation(activeReferenceKey, tr.camelotKey).compatible) {
        return false;
      }
      if (!q) return true;
      return (
        tr.title.toLowerCase().includes(q) ||
        tr.artist.toLowerCase().includes(q) ||
        tr.genre.toLowerCase().includes(q) ||
        tr.camelotKey.toLowerCase().includes(q) ||
        String(tr.bpm).includes(q)
      );
    });

    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sortField === 'title') cmp = (a.title ?? '').localeCompare(b.title ?? '');
      else if (sortField === 'artist') cmp = (a.artist ?? '').localeCompare(b.artist ?? '');
      else if (sortField === 'bpm') cmp = (a.bpm || 0) - (b.bpm || 0);
      else if (sortField === 'key') cmp = (a.camelotKey ?? '').localeCompare(b.camelotKey ?? '');
      else if (sortField === 'length') cmp = (a.durationSec || 0) - (b.durationSec || 0);
      return sortAsc ? cmp : -cmp;
    });
  }, [tracks, folderFilter, onlyHarmonic, activeReferenceKey, searchQuery, sortField, sortAsc]);

  const selectedTrack =
    tracks.find((t) => t.id === selectedTrackId) || filteredTracks[0] || tracks[0] || null;

  const geniusRecommendations = useMemo(() => {
    return tracks
      .filter((tr) => tr.id !== loadedDeckATrackId && tr.id !== loadedDeckBTrackId)
      .map((tr) => {
        const harm = getHarmonicRelation(activeReferenceKey, tr.camelotKey);
        const bpmDiff = Math.abs(tr.bpm - activeDeckBpm);
        const score = (harm.compatible ? 50 : 10) - Math.min(30, bpmDiff);
        return { track: tr, harm, bpmDiff, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);
  }, [tracks, loadedDeckATrackId, loadedDeckBTrackId, activeReferenceKey, activeDeckBpm]);

  const handleSortClick = (field: SortField) => {
    if (sortField === field) setSortAsc((v) => !v);
    else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  return (
    <div className="bg-[#1B1C20] border border-[#2F3139] rounded-b-xl overflow-hidden grid grid-cols-1 xl:grid-cols-12 min-h-[340px]">
      {/* PANE 1: LEFT FOLDER DIRECTORY TREE (Screenshot 1 exact) */}
      <div className="xl:col-span-2 bg-[#16171A] border-b xl:border-b-0 xl:border-r border-[#2C2E35] flex flex-col">
        <div className="px-2 py-1.5 bg-[#1F2025] border-b border-[#2C2E35] flex items-center justify-between">
          <span className="text-[10px] font-mono font-bold text-slate-300 uppercase tracking-wider">
            Folders
          </span>
          <label
            className="px-1.5 py-0.5 rounded bg-[#272930] hover:bg-cyan-500/20 border border-[#3B3E47] text-[9px] font-mono text-cyan-300 cursor-pointer flex items-center gap-1"
            title="Import local MP3 / WAV audio files into DJ browser"
          >
            <Upload className="w-2.5 h-2.5" />
            <span>Import</span>
            <input
              type="file"
              accept="audio/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onUploadLocalFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />
          </label>
        </div>

        <div className="p-1.5 space-y-0.5 overflow-y-auto max-h-[295px] text-[11px]">
          <button
            type="button"
            onClick={() => setExpandedRoot((v) => !v)}
            className="w-full px-1.5 py-1 rounded hover:bg-[#23252C] flex items-center gap-1 text-slate-200 font-semibold"
          >
            {expandedRoot ? (
              <ChevronDown className="w-3 h-3 text-slate-400" />
            ) : (
              <ChevronRight className="w-3 h-3 text-slate-400" />
            )}
            <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
            <span className="truncate">SoundDeck Vault</span>
          </button>

          {expandedRoot &&
            folderDefs.map((f) => {
              const active = folderFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFolderFilter(f.id)}
                  className={`w-full pl-5 pr-2 py-1 rounded flex items-center justify-between gap-1 text-left transition-colors ${
                    active
                      ? 'bg-[#2C2F38] text-white font-semibold'
                      : 'text-slate-400 hover:bg-[#22242B] hover:text-slate-200'
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <Folder className={`w-3 h-3 shrink-0 ${active ? 'text-cyan-400' : 'text-slate-500'}`} />
                    <span className="truncate text-[11px]">{f.label}</span>
                  </span>
                  <span className="text-[9px] font-mono text-slate-500 tabular-nums">{f.count}</span>
                </button>
              );
            })}
        </div>
      </div>

      {/* PANE 2: CENTER TRACK DATA TABLE (Search + Title/Artist/Remix/Length/Bpm/Key) */}
      <div className="xl:col-span-5 border-b xl:border-b-0 xl:border-r border-[#2C2E35] flex flex-col min-w-0 bg-[#18191D]">
        {/* Browser Search & Filters */}
        <div className="px-2.5 py-1.5 bg-[#1F2025] border-b border-[#2C2E35] flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[160px]">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search title, artist, BPM, Camelot key..."
              className="w-full pl-7 pr-2 py-1 rounded bg-[#121317] border border-[#32343D] text-[11px] text-slate-100 focus:outline-none focus:border-cyan-400"
            />
          </div>

          <div className="flex items-center gap-2 text-[10px] font-mono">
            <span className="text-slate-400 tabular-nums">{filteredTracks.length} files</span>
            <button
              type="button"
              onClick={() => setOnlyHarmonic((v) => !v)}
              className={`px-2 py-1 rounded border font-semibold ${
                onlyHarmonic
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                  : 'bg-[#272930] border-[#383A42] text-slate-400 hover:text-white'
              }`}
              title={`Filter keys compatible with ${activeReferenceKey}`}
            >
              KEY MATCH ({activeReferenceKey})
            </button>
          </div>
        </div>

        {/* Data Table */}
        <div className="overflow-auto max-h-[295px] flex-1">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead className="sticky top-0 bg-[#22242A] border-b border-[#31333B] text-[10px] font-mono text-slate-400 z-10">
              <tr>
                <th
                  onClick={() => handleSortClick('title')}
                  className="py-1.5 px-2 cursor-pointer hover:text-white"
                >
                  Title
                </th>
                <th
                  onClick={() => handleSortClick('artist')}
                  className="py-1.5 px-2 cursor-pointer hover:text-white hidden sm:table-cell"
                >
                  Artist
                </th>
                <th className="py-1.5 px-2 hidden md:table-cell">Remix</th>
                <th
                  onClick={() => handleSortClick('length')}
                  className="py-1.5 px-2 cursor-pointer hover:text-white text-right"
                >
                  Length
                </th>
                <th
                  onClick={() => handleSortClick('bpm')}
                  className="py-1.5 px-2 cursor-pointer hover:text-white text-right"
                >
                  Bpm
                </th>
                <th
                  onClick={() => handleSortClick('key')}
                  className="py-1.5 px-2 cursor-pointer hover:text-white text-center"
                >
                  Key
                </th>
                <th className="py-1.5 px-2 text-right">Deck</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#23252C]">
              {filteredTracks.map((tr) => {
                const isSelected = selectedTrack?.id === tr.id;
                const onA = loadedDeckATrackId === tr.id;
                const onB = loadedDeckBTrackId === tr.id;
                const harm = getHarmonicRelation(activeReferenceKey, tr.camelotKey);
                const isLoading = loadingTrackId === tr.id;

                return (
                  <tr
                    key={tr.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('application/x-sounddeck-track', tr.id);
                    }}
                    onClick={() => setSelectedTrackId(tr.id)}
                    onDoubleClick={() => onLoadTrackToDeck(onA ? 'B' : 'A', tr)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#2B2F3B] text-white'
                        : 'hover:bg-[#22242C] text-slate-300'
                    }`}
                  >
                    <td className="py-1 px-2 max-w-[165px] truncate font-medium">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            onA
                              ? 'bg-cyan-400'
                              : onB
                              ? 'bg-red-500'
                              : 'bg-slate-600'
                          }`}
                        />
                        <span className="truncate">{tr.title}</span>
                      </span>
                    </td>
                    <td className="py-1 px-2 max-w-[110px] truncate text-slate-400 hidden sm:table-cell">
                      {tr.artist}
                    </td>
                    <td className="py-1 px-2 max-w-[90px] truncate text-slate-500 hidden md:table-cell">
                      {tr.remix}
                    </td>
                    <td className="py-1 px-2 text-right font-mono tabular-nums text-slate-400">
                      {formatDjTime(tr.durationSec).replace(/\.\d$/, '')}
                    </td>
                    <td className="py-1 px-2 text-right font-mono tabular-nums text-slate-200">
                      {tr.bpm.toFixed(1)}
                    </td>
                    <td className="py-1 px-2 text-center font-mono">
                      <span
                        className={`px-1 py-0.5 rounded text-[10px] font-bold ${
                          harm.compatible
                            ? 'text-emerald-300 bg-emerald-500/15'
                            : 'text-amber-300/80'
                        }`}
                        title={harm.label}
                      >
                        {tr.camelotKey}
                      </span>
                    </td>
                    <td className="py-1 px-1.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={isLoading}
                          onClick={(e) => {
                            e.stopPropagation();
                            onLoadTrackToDeck('A', tr);
                          }}
                          className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border ${
                            onA
                              ? 'bg-cyan-500 text-slate-950 border-cyan-300'
                              : 'bg-[#262830] hover:bg-cyan-500/25 border-[#3A3D46] text-cyan-300'
                          }`}
                        >
                          A
                        </button>
                        <button
                          type="button"
                          disabled={isLoading}
                          onClick={(e) => {
                            e.stopPropagation();
                            onLoadTrackToDeck('B', tr);
                          }}
                          className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border ${
                            onB
                              ? 'bg-red-500 text-white border-red-300'
                              : 'bg-[#262830] hover:bg-red-500/25 border-[#3A3D46] text-red-300'
                          }`}
                        >
                          B
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddToSidelist(tr);
                          }}
                          className="px-1 py-0.5 rounded bg-[#262830] hover:bg-[#353844] border border-[#3A3D46] text-[9px] text-slate-300"
                          title="Add to Sidelist Queue"
                        >
                          +
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* PANE 3: RIGHT SIDEVIEW + TRACK INFO INSPECTOR */}
      <div className="xl:col-span-5 grid grid-cols-1 sm:grid-cols-12 bg-[#16171B]">
        {/* SIDEVIEW (7 cols): Sidelist / Remixes / Sampler / Automix / Karaoke / GeniusDJ */}
        <div className="sm:col-span-7 border-b sm:border-b-0 sm:border-r border-[#2C2E35] flex flex-col justify-between">
          <div className="px-2.5 py-1.5 bg-[#1F2025] border-b border-[#2C2E35] flex items-center justify-between">
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-200">
              {sideviewTab === 'Remixes'
                ? 'Alternative Remixes & Stems'
                : sideviewTab === 'GeniusDJ'
                ? 'GeniusDJ Smart Picks'
                : sideviewTab}
            </span>
            {selectedTrack && (
              <span className="text-[9px] font-mono text-slate-400 truncate max-w-[140px]">
                {selectedTrack.title}
              </span>
            )}
          </div>

          <div className="p-2 flex-1 overflow-y-auto max-h-[255px]">
            {/* 1. SIDELIST */}
            {sideviewTab === 'Sidelist' && (
              <div className="space-y-1.5">
                {sidelist.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-500">
                    Click <strong className="text-slate-300">+</strong> on any track in the browser to
                    queue it into Sidelist for live sets or Automix.
                  </div>
                ) : (
                  sidelist.map((item, idx) => (
                    <div
                      key={item.id}
                      className="px-2 py-1.5 rounded bg-[#1E2026] border border-[#2E3039] flex items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-100 truncate">
                          {idx + 1}. {item.track.title}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {item.track.bpm} BPM · {item.track.camelotKey}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onLoadTrackToDeck('A', item.track)}
                          className="px-1.5 py-0.5 rounded bg-[#272930] border border-cyan-500/40 text-[9px] font-mono text-cyan-300"
                        >
                          A
                        </button>
                        <button
                          type="button"
                          onClick={() => onLoadTrackToDeck('B', item.track)}
                          className="px-1.5 py-0.5 rounded bg-[#272930] border border-red-500/40 text-[9px] font-mono text-red-300"
                        >
                          B
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveFromSidelist(item.id)}
                          className="px-1.5 py-0.5 rounded bg-[#272930] border border-[#3B3D46] text-[9px] text-slate-400 hover:text-white"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* 2. ALTERNATIVE REMIXES (Screenshot 1 exact default sideview!) */}
            {sideviewTab === 'Remixes' && selectedTrack && (
              <div className="space-y-1.5">
                {(
                  [
                    {
                      id: 'acapella',
                      name: `${selectedTrack.title} (Acapella Stem Edit)`,
                      badge: 'Vocals Only',
                    },
                    {
                      id: 'instrumental',
                      name: `${selectedTrack.title} (Club Instrumental)`,
                      badge: 'Karaoke / Inst',
                    },
                    {
                      id: 'drums_bass',
                      name: `${selectedTrack.title} (Percussion & 808 Tool)`,
                      badge: 'Rhythm Loop',
                    },
                    {
                      id: 'full',
                      name: `${selectedTrack.title} (${selectedTrack.remix})`,
                      badge: 'Original Full',
                    },
                  ] as const
                ).map((rmx) => (
                  <div
                    key={rmx.id}
                    className="p-2 rounded bg-[#1E2026] border border-[#2E3039] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-slate-200 truncate">
                        {rmx.name}
                      </div>
                      <div className="text-[9px] font-mono text-cyan-300">{rmx.badge}</div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onLoadTrackRemixVariant('A', selectedTrack, rmx.id)}
                        className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400 text-[9px] font-mono font-bold text-cyan-200"
                      >
                        LOAD A
                      </button>
                      <button
                        type="button"
                        onClick={() => onLoadTrackRemixVariant('B', selectedTrack, rmx.id)}
                        className="px-1.5 py-0.5 rounded bg-red-500/20 border border-red-400 text-[9px] font-mono font-bold text-red-200"
                      >
                        LOAD B
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* 3. 16-PAD PERFORMANCE SAMPLER */}
            {sideviewTab === 'Sampler' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
                  <span>BANK 1 · 16 PADS</span>
                  <div className="flex items-center gap-1.5">
                    <span>VOL</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={samplerVolume}
                      onChange={(e) => onChangeSamplerVolume(Number(e.target.value))}
                      className="w-20 h-1.5 accent-cyan-400"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {SAMPLER_DROP_PADS.map((pad) => (
                    <button
                      key={pad.id}
                      type="button"
                      onClick={() => onTriggerSampler(pad.id)}
                      className={`py-2 px-1 rounded border text-[9px] font-mono font-bold truncate transition-colors ${
                        pad.accent === 'red'
                          ? 'bg-red-950/40 hover:bg-red-600/40 border-red-500/50 text-red-200'
                          : pad.accent === 'cyan'
                          ? 'bg-cyan-950/40 hover:bg-cyan-600/40 border-cyan-500/50 text-cyan-200'
                          : pad.accent === 'amber'
                          ? 'bg-amber-950/40 hover:bg-amber-600/40 border-amber-500/50 text-amber-200'
                          : 'bg-emerald-950/40 hover:bg-emerald-600/40 border-emerald-500/50 text-emerald-200'
                      }`}
                      title={`${pad.label} (Hotkey: ${pad.hotkey})`}
                    >
                      {pad.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 4. SMART AUTOMIX */}
            {sideviewTab === 'Automix' && (
              <div className="space-y-2.5 text-xs">
                <div className="p-2 rounded bg-[#1E2026] border border-[#2E3039] space-y-2">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-cyan-300 font-bold">PHRASE &amp; STEM AUTOMIX</span>
                    <span className="text-slate-400">{sidelist.length} queued</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onChangeAutomixBeats(8)}
                        className={`px-2 py-0.5 rounded border ${
                          automixBeats === 8
                            ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                            : 'bg-[#16171B] border-[#32343C] text-slate-400'
                        }`}
                      >
                        8 Beats
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeAutomixBeats(16)}
                        className={`px-2 py-0.5 rounded border ${
                          automixBeats === 16
                            ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                            : 'bg-[#16171B] border-[#32343C] text-slate-400'
                        }`}
                      >
                        16 Beats
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => onChangeAutomixBassSwap(!automixBassSwap)}
                      className={`px-2 py-0.5 rounded border ${
                        automixBassSwap
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                          : 'bg-[#16171B] border-[#32343C] text-slate-400'
                      }`}
                    >
                      Stem Bass Swap
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={automixActive}
                    onClick={() => onTriggerAutomix('AtoB')}
                    className="py-2 rounded bg-gradient-to-r from-cyan-600 to-red-600 text-white font-mono font-bold text-[10px] disabled:opacity-50"
                  >
                    {automixActive ? 'MIXING...' : 'AUTOMIX A → B'}
                  </button>
                  <button
                    type="button"
                    disabled={automixActive}
                    onClick={() => onTriggerAutomix('BtoA')}
                    className="py-2 rounded bg-gradient-to-r from-red-600 to-cyan-600 text-white font-mono font-bold text-[10px] disabled:opacity-50"
                  >
                    {automixActive ? 'MIXING...' : 'AUTOMIX B → A'}
                  </button>
                </div>
              </div>
            )}

            {/* 5. KARAOKE SINGER ROTATION & LIVE LYRICS */}
            {sideviewTab === 'Karaoke' && (
              <div className="space-y-2 text-[11px]">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onKaraokeVocalMute('A')}
                    className="flex-1 py-1 rounded bg-[#272930] hover:bg-cyan-500/20 border border-[#3B3E47] text-[9px] font-mono text-cyan-300"
                  >
                    MUTE VOCAL A
                  </button>
                  <button
                    type="button"
                    onClick={() => onKaraokeVocalMute('B')}
                    className="flex-1 py-1 rounded bg-[#272930] hover:bg-red-500/20 border border-[#3B3E47] text-[9px] font-mono text-red-300"
                  >
                    MUTE VOCAL B
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onKaraokeKeyShift('A', stepCamelotKey(activeReferenceKey, 1))
                    }
                    className="px-2 py-1 rounded bg-[#272930] border border-[#3B3E47] text-[9px] font-mono text-amber-300"
                  >
                    KEY +1
                  </button>
                </div>

                {/* Live Lyrics Box */}
                <div className="p-2 rounded bg-[#0D0E12] border border-[#2C2E35] space-y-1">
                  <div className="text-[9px] font-mono text-slate-500">LIVE LYRICS PROMPTER</div>
                  {selectedTrack?.karaokeLines && selectedTrack.karaokeLines.length > 0 ? (
                    selectedTrack.karaokeLines.map((ln, idx) => {
                      const nextT = selectedTrack.karaokeLines?.[idx + 1]?.timeSec ?? 999;
                      const isCurrent =
                        activeDeckPlayingPosSec >= ln.timeSec && activeDeckPlayingPosSec < nextT;
                      return (
                        <div
                          key={idx}
                          className={`text-xs transition-colors ${
                            isCurrent ? 'text-cyan-300 font-bold' : 'text-slate-400'
                          }`}
                        >
                          {ln.text}
                        </div>
                      );
                    })
                  ) : (
                    <div className="text-[11px] text-slate-400">
                      Instrumental / Cue mode — toggle Vocal Remover above for backing track karaoke.
                    </div>
                  )}
                </div>

                {/* Singer Queue */}
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    value={karaokeSinger}
                    onChange={(e) => setKaraokeSinger(e.target.value)}
                    placeholder="Add singer name..."
                    className="flex-1 px-2 py-1 rounded bg-[#101115] border border-[#32343C] text-[10px] text-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!karaokeSinger.trim() || !selectedTrack) return;
                      setKaraokeQueue((q) => [
                        ...q,
                        {
                          id: `kq-${Date.now()}`,
                          singerName: karaokeSinger.trim(),
                          trackTitle: selectedTrack.title,
                          keyShift: 0,
                        },
                      ]);
                      setKaraokeSinger('');
                    }}
                    className="px-2 py-1 rounded bg-cyan-500 text-slate-950 font-bold text-[10px]"
                  >
                    + Queue
                  </button>
                </div>
                <div className="space-y-1">
                  {karaokeQueue.map((k, i) => (
                    <div
                      key={k.id}
                      className="px-2 py-1 rounded bg-[#1E2026] flex items-center justify-between text-[10px]"
                    >
                      <span className="text-slate-200 truncate">
                        {i + 1}. <strong>{k.singerName}</strong> — {k.trackTitle}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setKaraokeQueue((q) => q.filter((x) => x.id !== k.id))
                        }
                        className="text-slate-500 hover:text-white"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 6. GENIUSDJ HARMONIC RECOMMENDER */}
            {sideviewTab === 'GeniusDJ' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[9px] font-mono text-emerald-300 bg-emerald-950/30 border border-emerald-500/30 px-2 py-1 rounded">
                  <span>ACTIVE REFERENCE: {activeReferenceKey} · {activeDeckBpm.toFixed(1)} BPM</span>
                  <span>{CAMELOT_WHEEL_SEGMENTS.length} KEYS</span>
                </div>
                {geniusRecommendations.map(({ track, harm }) => (
                  <div
                    key={track.id}
                    className="px-2 py-1.5 rounded bg-[#1E2026] border border-[#2E3039] flex items-center justify-between gap-2 text-[10px]"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-100 truncate">{track.title}</div>
                      <div className="font-mono text-[9px] text-slate-400">
                        {track.bpm} BPM ·{' '}
                        <span className={harm.compatible ? 'text-emerald-300' : 'text-amber-300'}>
                          {track.camelotKey} ({harm.label})
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onLoadTrackToDeck('A', track)}
                        className="px-1.5 py-0.5 rounded bg-[#272930] border border-cyan-500/40 text-cyan-300 font-mono font-bold text-[9px]"
                      >
                        A
                      </button>
                      <button
                        type="button"
                        onClick={() => onLoadTrackToDeck('B', track)}
                        className="px-1.5 py-0.5 rounded bg-[#272930] border border-red-500/40 text-red-300 font-mono font-bold text-[9px]"
                      >
                        B
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Bottom Sideview Tabs (Screenshot 1 exact strip) */}
          <div className="grid grid-cols-6 bg-[#1C1D22] border-t border-[#2C2E35] text-[9px] font-mono">
            {(
              [
                { id: 'Sidelist', icon: ListMusic },
                { id: 'Remixes', icon: Sparkles },
                { id: 'Sampler', icon: Plus },
                { id: 'Automix', icon: Repeat },
                { id: 'Karaoke', icon: Mic2 },
                { id: 'GeniusDJ', icon: Compass },
              ] as { id: SideviewTabId; icon: typeof ListMusic }[]
            ).map(({ id, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => onChangeSideviewTab(id)}
                className={`py-1.5 px-1 flex flex-col items-center justify-center gap-0.5 border-t-2 transition-colors ${
                  sideviewTab === id
                    ? 'bg-[#282A32] border-cyan-400 text-slate-100 font-bold'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-3 h-3" />
                <span className="truncate max-w-full">{id}</span>
              </button>
            ))}
          </div>
        </div>

        {/* FAR RIGHT TRACK INFO INSPECTOR (5 cols — exact Screenshot 1 bottom right!) */}
        <div className="sm:col-span-5 p-2.5 flex flex-col justify-between gap-2 bg-[#141519] text-xs">
          {selectedTrack ? (
            <>
              {/* Mini Audition Player Strip */}
              <div className="flex items-center gap-1.5 bg-[#0D0E12] border border-[#2C2E35] rounded px-1.5 py-1">
                <button
                  type="button"
                  onClick={() => onToggleAuditionTrack(selectedTrack)}
                  className="p-1 rounded bg-[#25272E] hover:bg-cyan-500/20 text-cyan-300"
                  title="Audition track in headphones (Sandbox preview)"
                >
                  {auditioningTrackId === selectedTrack.id ? (
                    <Square className="w-3 h-3 fill-current text-red-400" />
                  ) : (
                    <Play className="w-3 h-3 fill-current" />
                  )}
                </button>
                <div className="flex-1 h-4 bg-[#171920] rounded overflow-hidden flex items-center gap-[1px] px-1">
                  {Array.from({ length: 28 }).map((_, idx) => (
                    <span
                      key={idx}
                      className="flex-1 bg-cyan-400/75 rounded-sm"
                      style={{ height: `${25 + ((idx * 19 + selectedTrack.coverHue) % 70)}%` }}
                    />
                  ))}
                </div>
                <Headphones className="w-3 h-3 text-slate-500" />
              </div>

              {/* Cover + Duration + Key + Stars */}
              <div className="flex items-start gap-2.5">
                <div
                  className="w-16 h-16 rounded border border-[#34363F] shrink-0 flex flex-col items-center justify-center p-1 text-center shadow-md"
                  style={{
                    background: `linear-gradient(145deg, hsl(${selectedTrack.coverHue}, 75%, 42%), hsl(${
                      (selectedTrack.coverHue + 45) % 360
                    }, 60%, 16%))`,
                  }}
                >
                  <span className="text-[10px] font-bold text-white leading-tight line-clamp-2">
                    {selectedTrack.title}
                  </span>
                </div>

                <div className="flex-1 min-w-0 space-y-1 text-right font-mono">
                  <div className="text-xs font-bold text-slate-200 tabular-nums">
                    {formatDjTime(selectedTrack.durationSec).replace(/\.\d$/, '')}
                  </div>
                  <div className="text-[11px] font-bold text-cyan-300">
                    {selectedTrack.camelotKey}
                  </div>
                  <div className="flex items-center justify-end gap-0.5">
                    {[1, 2, 3, 4, 5].map((starVal) => (
                      <button
                        key={starVal}
                        type="button"
                        onClick={() => onUpdateTrackMeta(selectedTrack.id, { rating: starVal })}
                        className="p-0.5"
                        title={`Rate ${starVal} stars`}
                      >
                        <Star
                          className={`w-3 h-3 ${
                            starVal <= selectedTrack.rating
                              ? 'text-amber-400 fill-amber-400'
                              : 'text-slate-600'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Metadata Block matching Screenshot 1 right sidebar */}
              <div className="space-y-1 border-t border-[#262830] pt-2 text-[11px]">
                <div className="font-bold text-slate-100 truncate">{selectedTrack.title}</div>
                <div className="text-slate-400 truncate">{selectedTrack.artist}</div>

                <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 pt-1 text-[10px] font-mono">
                  <span className="text-slate-500">Year:</span>
                  <span className="text-slate-300 text-right">{selectedTrack.year}</span>
                  <span className="text-slate-500">Album:</span>
                  <span className="text-slate-300 text-right truncate">{selectedTrack.album}</span>
                  <span className="text-slate-500">Genre:</span>
                  <span className="text-slate-300 text-right truncate">{selectedTrack.genre}</span>
                  <span className="text-slate-500">First Seen:</span>
                  <span className="text-slate-300 text-right">{selectedTrack.firstSeen}</span>
                  <span className="text-slate-500">Last Play:</span>
                  <span className="text-slate-300 text-right">{selectedTrack.lastPlay}</span>
                  <span className="text-slate-500">Play Count:</span>
                  <span className="text-slate-200 font-bold text-right">{selectedTrack.playCount}</span>
                </div>

                <div className="pt-1">
                  <input
                    type="text"
                    value={selectedTrack.comment}
                    onChange={(e) =>
                      onUpdateTrackMeta(selectedTrack.id, { comment: e.target.value })
                    }
                    placeholder="DJ Cue / Transition comment..."
                    className="w-full px-1.5 py-1 rounded bg-[#0E0F13] border border-[#2C2E35] text-[10px] text-slate-300 focus:outline-none focus:border-cyan-400"
                  />
                </div>
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-500 m-auto">Select a track to inspect metadata</div>
          )}
        </div>
      </div>
    </div>
  );
}
