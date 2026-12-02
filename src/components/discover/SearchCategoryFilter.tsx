import { Disc3, LayoutGrid, Music2, Sparkles, UserCheck } from 'lucide-react';

export type DiscoverSearchCategory = 'all' | 'tracks' | 'albums' | 'new_releases' | 'artists';

interface SearchCategoryFilterProps {
  value: DiscoverSearchCategory;
  onChange: (category: DiscoverSearchCategory) => void;
  counts?: {
    tracks?: number;
    albums?: number;
    newReleases?: number;
    artists?: number;
  };
  loading?: boolean;
  compact?: boolean;
}

export function SearchCategoryFilter({
  value,
  onChange,
  counts,
  loading = false,
  compact = false,
}: SearchCategoryFilterProps) {
  const options: Array<{
    id: DiscoverSearchCategory;
    label: string;
    count?: number;
    icon: typeof LayoutGrid;
  }> = [
    { id: 'all', label: 'All', icon: LayoutGrid },
    { id: 'tracks', label: 'Tracks', count: counts?.tracks, icon: Music2 },
    { id: 'albums', label: 'Albums', count: counts?.albums, icon: Disc3 },
    { id: 'new_releases', label: 'New Releases', count: counts?.newReleases, icon: Sparkles },
    { id: 'artists', label: 'Artists', count: counts?.artists, icon: UserCheck },
  ];

  return (
    <div
      role="tablist"
      aria-label="Filter search results by category"
      className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5"
    >
      <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 mr-1 shrink-0 hidden sm:inline">
        Filter:
      </span>
      {options.map((opt) => {
        const Icon = opt.icon;
        const isActive = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(opt.id)}
            className={`inline-flex items-center gap-1.5 rounded-full font-semibold transition-all shrink-0 whitespace-nowrap ${
              compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
            } ${
              isActive
                ? 'bg-emerald-500 text-slate-950 shadow-[0_0_12px_rgba(16,185,129,0.28)]'
                : 'bg-[#161A22] hover:bg-[#202632] text-slate-300 border border-[#262C38] hover:border-[#343C4C]'
            }`}
          >
            <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-slate-950' : 'text-emerald-400'}`} />
            <span>{opt.label}</span>
            {typeof opt.count === 'number' && (
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono tabular-nums ${
                  isActive
                    ? 'bg-slate-950/20 text-slate-950 font-bold'
                    : 'bg-[#0B0D10] text-slate-400'
                }`}
              >
                {loading && opt.count === 0 ? '…' : opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
