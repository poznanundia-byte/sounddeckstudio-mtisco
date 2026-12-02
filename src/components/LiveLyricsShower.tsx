import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic2,
  RefreshCw,
  Loader2,
  Maximize2,
  Minimize2,
  Music2,
  CheckCircle2,
  FileText,
  Globe,
  Languages,
  Filter,
} from 'lucide-react';
import { type GlobalSearchTrack } from '../types/discoverPlayer';
import { safeApiFetch } from '../services/apiClient';
import {
  LYRICS_LANGUAGE_OPTIONS,
  getLyricsLanguageOption,
  detectLyricsLanguage,
  scoreLyricsLanguageMatch,
  type LyricsLanguageCode,
} from '../constants/lyricsLanguages';

interface LiveLyricsShowerProps {
  activeTrack: GlobalSearchTrack | null;
  isPlaying?: boolean;
  currentTime?: number;
  duration?: number;
  onSeek?: (timeSec: number) => void;
  karaokeMode?: boolean;
  onToggleKaraoke?: () => void;
  selectedLanguage?: LyricsLanguageCode;
  onLanguageChange?: (lang: LyricsLanguageCode) => void;
  strictLanguageFilter?: boolean;
  onToggleStrictLanguageFilter?: (strict: boolean) => void;
}

interface SyncedLyricLine {
  timeSec: number;
  text: string;
}

interface LyricsApiResponse {
  synced: boolean;
  instrumental: boolean;
  source: string;
  matchedTrack: string;
  matchedArtist: string;
  durationSec: number;
  syncedLines: SyncedLyricLine[];
  plainLines: string[];
  requestedLanguage?: LyricsLanguageCode;
  detectedLanguage?: LyricsLanguageCode;
  languageLabel?: string;
  languageMatched?: boolean;
  translated?: boolean;
  filteredOutByLanguage?: boolean;
  rtl?: boolean;
  languageNotice?: string;
  originalLanguage?: LyricsLanguageCode;
  originalLanguageLabel?: string;
  originalSyncedLines?: SyncedLyricLine[];
  originalPlainLines?: string[];
}

interface LrclibCandidateRow {
  trackName?: string;
  artistName?: string;
  duration?: number;
  instrumental?: boolean;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

function parseLrcClient(lrcText: string): SyncedLyricLine[] {
  const lines: SyncedLyricLine[] = [];
  const tagRegex = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  for (const row of lrcText.split(/\r?\n/)) {
    const timestamps: number[] = [];
    let m: RegExpExecArray | null;
    tagRegex.lastIndex = 0;
    while ((m = tagRegex.exec(row)) !== null) {
      const min = Number(m[1]);
      const sec = Number(m[2]);
      const fracRaw = m[3] || '0';
      timestamps.push(min * 60 + sec + Number(fracRaw) / Math.pow(10, fracRaw.length));
    }
    const cleanText = row.replace(tagRegex, '').trim();
    if (timestamps.length > 0 && cleanText) {
      for (const ts of timestamps) {
        lines.push({ timeSec: Number(ts.toFixed(2)), text: cleanText });
      }
    }
  }
  return lines.sort((a, b) => a.timeSec - b.timeSec);
}

function formatTs(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function LiveLyricsShower({
  activeTrack,
  isPlaying = false,
  currentTime = 0,
  duration = 0,
  onSeek,
  karaokeMode = false,
  onToggleKaraoke,
  selectedLanguage,
  onLanguageChange,
  strictLanguageFilter,
  onToggleStrictLanguageFilter,
}: LiveLyricsShowerProps) {
  const [lyricsData, setLyricsData] = useState<LyricsApiResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [syncOffset, setSyncOffset] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [internalLang, setInternalLang] = useState<LyricsLanguageCode>('auto');
  const [internalStrictFilter, setInternalStrictFilter] = useState(false);
  const [showOriginalVersion, setShowOriginalVersion] = useState(false);

  const effectiveLanguage: LyricsLanguageCode = selectedLanguage ?? internalLang;
  const effectiveStrictFilter = strictLanguageFilter ?? internalStrictFilter;

  const handleSelectLanguage = (lang: LyricsLanguageCode) => {
    if (onLanguageChange) {
      onLanguageChange(lang);
    } else {
      setInternalLang(lang);
    }
  };

  const handleToggleStrict = (strict: boolean) => {
    if (onToggleStrictLanguageFilter) {
      onToggleStrictLanguageFilter(strict);
    } else {
      setInternalStrictFilter(strict);
    }
  };

  const scrollBoxRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    setSyncOffset(0);
    setFetchError(null);
    setShowOriginalVersion(false);
    if (!activeTrack) {
      setLyricsData(null);
      return;
    }

    let cancelled = false;
    async function loadLyrics() {
      if (!activeTrack) return;
      setLoading(true);
      try {
        const res = await safeApiFetch<LyricsApiResponse>(
          `/api/discover/lyrics?title=${encodeURIComponent(activeTrack.title)}&artist=${encodeURIComponent(
            activeTrack.artist
          )}&duration=${Math.round(activeTrack.durationSec || 0)}&language=${encodeURIComponent(
            effectiveLanguage
          )}&strict=${effectiveStrictFilter ? 'true' : 'false'}`
        );

        if (res.ok && res.data && !cancelled) {
          setLyricsData(res.data);
          return;
        }

        // Direct CORS-enabled LRCLIB fallback when running as static GitHub Pages build
        const langOpt = getLyricsLanguageOption(effectiveLanguage);
        const cleanTitle = activeTrack.title
          .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
          .replace(/\s+-\s+.*$/, '')
          .trim();
        const lrcRes = await fetch(
          `https://lrclib.net/api/search?track_name=${encodeURIComponent(
            cleanTitle || activeTrack.title
          )}&artist_name=${encodeURIComponent(activeTrack.artist)}`
        );
        if (!lrcRes.ok) {
          throw new Error('Lyrics database temporarily unreachable');
        }
        let rows = (await lrcRes.json()) as LrclibCandidateRow[];

        // Also search with regional language hint when a specific language is requested
        if (effectiveLanguage !== 'auto') {
          try {
            const hintedRes = await fetch(
              `https://lrclib.net/api/search?q=${encodeURIComponent(
                `${cleanTitle || activeTrack.title} ${activeTrack.artist} ${langOpt.nativeLabel}`
              )}`
            );
            if (hintedRes.ok) {
              const hintedRows = (await hintedRes.json()) as LrclibCandidateRow[];
              rows = [...rows, ...hintedRows];
            }
          } catch {
            // Keep primary search rows if secondary lookup fails
          }
        }

        const best =
          rows.length === 0
            ? undefined
            : [...rows].sort((a, b) => {
                const textA = a.syncedLyrics || a.plainLyrics || '';
                const textB = b.syncedLyrics || b.plainLyrics || '';
                const scoreA =
                  (a.syncedLyrics ? 60 : a.plainLyrics ? 10 : 0) +
                  (effectiveLanguage !== 'auto'
                    ? scoreLyricsLanguageMatch(textA, effectiveLanguage)
                    : 0);
                const scoreB =
                  (b.syncedLyrics ? 60 : b.plainLyrics ? 10 : 0) +
                  (effectiveLanguage !== 'auto'
                    ? scoreLyricsLanguageMatch(textB, effectiveLanguage)
                    : 0);
                return scoreB - scoreA;
              })[0];

        if (!cancelled) {
          if (!best) {
            setLyricsData({
              synced: false,
              instrumental: false,
              source: 'lrclib',
              matchedTrack: activeTrack.title,
              matchedArtist: activeTrack.artist,
              durationSec: activeTrack.durationSec || 0,
              syncedLines: [],
              plainLines: [],
              requestedLanguage: effectiveLanguage,
              detectedLanguage: 'auto',
              languageLabel: langOpt.label,
              languageMatched: effectiveLanguage === 'auto',
              filteredOutByLanguage: false,
            });
          } else {
            const syncedLines = best.syncedLyrics ? parseLrcClient(best.syncedLyrics) : [];
            const plainLines = (best.plainLyrics || '')
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter(Boolean);
            const sampleText =
              syncedLines.map((l) => l.text).join('\n') || plainLines.join('\n');
            const detectedLang = detectLyricsLanguage(sampleText);
            const detectedOpt = getLyricsLanguageOption(detectedLang);
            const langScore =
              effectiveLanguage !== 'auto'
                ? scoreLyricsLanguageMatch(sampleText, effectiveLanguage)
                : 180;
            const languageMatched =
              effectiveLanguage === 'auto' ||
              detectedLang === effectiveLanguage ||
              langScore >= 90;

            if (effectiveStrictFilter && effectiveLanguage !== 'auto' && !languageMatched) {
              setLyricsData({
                synced: false,
                instrumental: false,
                source: 'lrclib',
                matchedTrack: best.trackName || activeTrack.title,
                matchedArtist: best.artistName || activeTrack.artist,
                durationSec: Math.round(best.duration || activeTrack.durationSec || 0),
                syncedLines: [],
                plainLines: [],
                requestedLanguage: effectiveLanguage,
                detectedLanguage: detectedLang,
                languageLabel: langOpt.label,
                languageMatched: false,
                filteredOutByLanguage: true,
                originalLanguage: detectedLang,
                originalLanguageLabel: detectedOpt.label,
                languageNotice: `Filtered out ${detectedOpt.label} entry because strict ${langOpt.label} filter is enabled.`,
              });
              return;
            }

            setLyricsData({
              synced: syncedLines.length > 0,
              instrumental:
                Boolean(best.instrumental) &&
                syncedLines.length === 0 &&
                plainLines.length === 0,
              source: 'lrclib',
              matchedTrack: best.trackName || activeTrack.title,
              matchedArtist: best.artistName || activeTrack.artist,
              durationSec: Math.round(best.duration || activeTrack.durationSec || 0),
              syncedLines,
              plainLines,
              requestedLanguage: effectiveLanguage,
              detectedLanguage: detectedLang,
              languageLabel: detectedOpt.label,
              languageMatched,
              filteredOutByLanguage: false,
              rtl: Boolean(detectedOpt.rtl),
              languageNotice:
                effectiveLanguage !== 'auto' && !languageMatched
                  ? `Showing native ${detectedOpt.label} lyrics (connect full backend for automatic ${langOpt.label} translation).`
                  : undefined,
            });
          }
        }
      } catch (err) {
        if (!cancelled) {
          setFetchError(
            err instanceof Error ? err.message : 'Could not fetch synchronized lyrics'
          );
          setLyricsData(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadLyrics();
    return () => {
      cancelled = true;
    };
  }, [
    activeTrack?.id,
    activeTrack?.title,
    activeTrack?.artist,
    activeTrack?.durationSec,
    effectiveLanguage,
    effectiveStrictFilter,
    reloadNonce,
  ]);

  const syncedLines = useMemo(() => {
    if (showOriginalVersion && lyricsData?.translated && lyricsData.originalSyncedLines?.length) {
      return lyricsData.originalSyncedLines;
    }
    return lyricsData?.syncedLines ?? [];
  }, [lyricsData, showOriginalVersion]);

  const plainLines = useMemo(() => {
    if (showOriginalVersion && lyricsData?.translated && lyricsData.originalPlainLines?.length) {
      return lyricsData.originalPlainLines;
    }
    return lyricsData?.plainLines ?? [];
  }, [lyricsData, showOriginalVersion]);

  const activeRtl = useMemo(() => {
    if (showOriginalVersion && lyricsData?.translated) {
      return Boolean(getLyricsLanguageOption(lyricsData.originalLanguage).rtl);
    }
    return Boolean(
      lyricsData?.rtl || getLyricsLanguageOption(lyricsData?.detectedLanguage).rtl
    );
  }, [lyricsData, showOriginalVersion]);

  const effectiveDuration = Math.max(
    1,
    duration || lyricsData?.durationSec || activeTrack?.durationSec || 30
  );

  // If no synced lines exist but we have plain lines, proportionally distribute them across the track duration
  const effectiveSyncedLines = useMemo(() => {
    if (syncedLines.length > 0) return syncedLines;
    if (plainLines.length === 0) return [];
    const dur = Math.max(30, effectiveDuration);
    return plainLines.map((text, idx) => ({
      timeSec: Number(((idx / Math.max(1, plainLines.length)) * dur).toFixed(2)),
      text,
    }));
  }, [syncedLines, plainLines, effectiveDuration]);

  const adjustedTime = currentTime + syncOffset;

  const activeLineIdx = useMemo(() => {
    if (effectiveSyncedLines.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < effectiveSyncedLines.length; i++) {
      if (adjustedTime + 0.4 >= effectiveSyncedLines[i].timeSec) {
        idx = i;
      } else {
        break;
      }
    }
    // If playback just started or hasn't reached first lyric yet, highlight first line gently
    return idx >= 0 ? idx : 0;
  }, [adjustedTime, effectiveSyncedLines]);

  // Keep active lyric centered smoothly inside its own scroll container (Spotify/Boomplay feel)
  useEffect(() => {
    if (activeLineIdx < 0) return;
    const container = scrollBoxRef.current;
    const activeEl = lineRefs.current[activeLineIdx];
    if (!container || !activeEl) return;

    const targetTop =
      activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2;
    container.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth',
    });
  }, [activeLineIdx]);

  const requestedLangOption = getLyricsLanguageOption(effectiveLanguage);
  const displayedLangLabel = showOriginalVersion
    ? lyricsData?.originalLanguageLabel || 'Original'
    : lyricsData?.languageLabel ||
      getLyricsLanguageOption(lyricsData?.detectedLanguage || effectiveLanguage).label;

  return (
    <div className="rounded-xl bg-[#13161B] border border-[#232833] p-5 space-y-4 shadow-xl relative overflow-hidden">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[#232833] pb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
            <Mic2 className="w-4 h-4 text-amber-400" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Synchronized Lyrics Shower
              </h3>
              {loading ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[10px] font-mono font-semibold text-amber-300">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  SYNCING LRC...
                </span>
              ) : lyricsData?.synced ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-[10px] font-mono font-semibold text-emerald-300">
                  <CheckCircle2 className="w-3 h-3" />
                  SYNCED LRC · LRCLIB
                </span>
              ) : plainLines.length > 0 ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/35 text-[10px] font-mono font-semibold text-cyan-300">
                  <FileText className="w-3 h-3" />
                  TEXT LYRICS (UNSYNCED)
                </span>
              ) : lyricsData?.instrumental ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-500/15 border border-purple-500/35 text-[10px] font-mono font-semibold text-purple-300">
                  INSTRUMENTAL
                </span>
              ) : null}

              {(lyricsData?.syncedLines.length || lyricsData?.plainLines.length) ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0B0D10] border border-[#232833] text-[10px] font-mono font-semibold text-amber-300">
                  <Globe className="w-3 h-3 text-amber-400" />
                  {displayedLangLabel}
                  {lyricsData?.translated && !showOriginalVersion
                    ? ' · ADAPTED'
                    : ' · NATIVE'}
                </span>
              ) : null}
            </div>
            <p className="text-xs text-amber-400 truncate max-w-md font-medium mt-0.5">
              {activeTrack
                ? `${activeTrack.title} — ${activeTrack.artist}`
                : 'Play any track in Discover to view real-time synced lyrics'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Quick Regional Language Selector & Original Toggle */}
          <div className="flex items-center gap-1.5 bg-[#0B0D10] px-2.5 py-1 rounded-lg border border-[#232833]">
            <Languages className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <select
              aria-label="Lyrics regional language"
              value={effectiveLanguage}
              onChange={(e) => handleSelectLanguage(e.target.value as LyricsLanguageCode)}
              className="bg-transparent text-xs text-slate-200 focus:outline-none cursor-pointer pr-1"
            >
              {LYRICS_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code} className="bg-[#13161B] text-slate-100">
                  {opt.label} ({opt.regionHint})
                </option>
              ))}
            </select>
            {effectiveLanguage !== 'auto' && (
              <button
                type="button"
                onClick={() => handleToggleStrict(!effectiveStrictFilter)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold flex items-center gap-1 transition-colors ${
                  effectiveStrictFilter
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
                title={
                  effectiveStrictFilter
                    ? 'Strict Native Filter ON: hides tracks/lyrics not natively in selected language'
                    : 'Adapt/Request Mode: matches native lyrics first or adapts to selected language'
                }
              >
                <Filter className="w-2.5 h-2.5" />
                <span>{effectiveStrictFilter ? 'Filter ON' : 'Request'}</span>
              </button>
            )}
          </div>

          {lyricsData?.translated &&
            ((lyricsData.originalSyncedLines?.length ?? 0) > 0 ||
              (lyricsData.originalPlainLines?.length ?? 0) > 0) && (
              <button
                type="button"
                onClick={() => setShowOriginalVersion((v) => !v)}
                className="px-2.5 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-cyan-500/40 text-xs font-medium text-cyan-300 transition-colors"
                title="Switch between original regional wording and adapted translation"
              >
                {showOriginalVersion
                  ? `Show ${lyricsData.languageLabel || requestedLangOption.label}`
                  : `View Original (${lyricsData.originalLanguageLabel || 'Native'})`}
              </button>
            )}

          {effectiveSyncedLines.length > 0 && (
            <div className="flex items-center gap-1.5 bg-[#0B0D10] px-3 py-1.5 rounded-lg border border-[#232833] text-xs font-mono text-slate-300 tabular-nums">
              <span className="text-slate-400">Sync Offset:</span>
              <button
                type="button"
                onClick={() =>
                  setSyncOffset((prev) => Number(Math.max(-5, prev - 0.1).toFixed(2)))
                }
                className="text-amber-400 hover:text-amber-200 font-bold px-1"
                title="Shift lyrics earlier by 100ms (-0.1s)"
              >
                -100ms
              </button>
              <button
                type="button"
                onClick={() =>
                  setSyncOffset((prev) => Number(Math.max(-5, prev - 0.5).toFixed(2)))
                }
                className="text-slate-400 hover:text-slate-200 px-1 text-[11px]"
                title="Shift lyrics earlier by 500ms (-0.5s)"
              >
                -0.5s
              </button>
              <span className="text-amber-300 min-w-[52px] text-center font-bold">
                {syncOffset === 0
                  ? '0ms'
                  : syncOffset > 0
                  ? `+${Math.round(syncOffset * 1000)}ms`
                  : `${Math.round(syncOffset * 1000)}ms`}
              </span>
              <button
                type="button"
                onClick={() =>
                  setSyncOffset((prev) => Number(Math.min(5, prev + 0.1).toFixed(2)))
                }
                className="text-amber-400 hover:text-amber-200 font-bold px-1"
                title="Shift lyrics later by 100ms (+0.1s)"
              >
                +100ms
              </button>
              <button
                type="button"
                onClick={() =>
                  setSyncOffset((prev) => Number(Math.min(5, prev + 0.5).toFixed(2)))
                }
                className="text-slate-400 hover:text-slate-200 px-1 text-[11px]"
                title="Shift lyrics later by 500ms (+0.5s)"
              >
                +0.5s
              </button>
              {syncOffset !== 0 && (
                <button
                  type="button"
                  onClick={() => setSyncOffset(0)}
                  className="text-xs text-rose-400 hover:text-rose-300 ml-1 font-sans px-1"
                  title="Reset offset to 0"
                >
                  Reset
                </button>
              )}
            </div>
          )}

          {onToggleKaraoke &&
            (() => {
              const hasLyricsSync = Boolean(activeTrack && effectiveSyncedLines.length > 0);
              const canToggleKaraoke = hasLyricsSync || karaokeMode;
              return (
                <button
                  type="button"
                  onClick={onToggleKaraoke}
                  disabled={!canToggleKaraoke}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                    karaokeMode
                      ? 'bg-gradient-to-r from-purple-600 to-pink-600 text-white shadow-lg shadow-purple-600/30'
                      : 'bg-[#0B0D10] hover:bg-[#1B2028] text-slate-300 border border-[#232833]'
                  }`}
                  title={
                    !canToggleKaraoke
                      ? 'Play a track with active lyrics sync to enable Karaoke Mode'
                      : karaokeMode
                      ? 'Disable Karaoke Mode (Restore Original Vocals)'
                      : 'Enable Karaoke Mode (Suppress Original Vocals)'
                  }
                >
                  <Mic2
                    className={`w-3.5 h-3.5 ${
                      karaokeMode ? 'animate-pulse text-pink-300' : 'text-amber-400'
                    }`}
                  />
                  <span>{karaokeMode ? 'Karaoke ON' : 'Karaoke Mode'}</span>
                </button>
              );
            })()}

          <button
            type="button"
            onClick={() => {
              setSyncOffset(0);
              setReloadNonce((n) => n + 1);
            }}
            className="p-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-slate-300"
            title="Re-fetch synced lyrics"
            aria-label="Reload synced lyrics"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-amber-400 ${loading ? 'animate-spin' : ''}`}
            />
          </button>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="p-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-slate-300"
            title={expanded ? 'Collapse lyrics panel' : 'Expand lyrics panel'}
            aria-label={expanded ? 'Collapse lyrics panel' : 'Expand lyrics panel'}
          >
            {expanded ? (
              <Minimize2 className="w-3.5 h-3.5 text-amber-400" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5 text-amber-400" />
            )}
          </button>
        </div>
      </div>

      {lyricsData?.languageNotice && !lyricsData.filteredOutByLanguage && (
        <div className="px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-300 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <Globe className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>{lyricsData.languageNotice}</span>
          </div>
          {effectiveLanguage !== 'auto' && !lyricsData.languageMatched && (
            <button
              type="button"
              onClick={() => handleSelectLanguage('auto')}
              className="text-[11px] font-semibold text-amber-400 hover:text-amber-300 shrink-0"
            >
              Reset to Auto
            </button>
          )}
        </div>
      )}

      {karaokeMode && (
        <div className="p-2.5 rounded-lg bg-purple-950/50 border border-purple-700/60 text-xs text-purple-200 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <Mic2 className="w-4 h-4 shrink-0 text-pink-400 animate-pulse" />
            <span>
              <strong>Karaoke Mode Active:</strong> Original center vocals are suppressed via Web Audio phase-cancellation for &ldquo;{activeTrack?.title || 'active track'}&rdquo;. Sing along with the synced lines below!
            </span>
          </div>
          {onToggleKaraoke && (
            <button
              type="button"
              onClick={onToggleKaraoke}
              className="px-2.5 py-1 rounded bg-purple-900/70 hover:bg-purple-800 text-[11px] font-semibold text-purple-100 border border-purple-500/40 shrink-0"
            >
              Restore Vocals
            </button>
          )}
        </div>
      )}

      {/* Synchronized Lyric Viewport */}
      <div
        ref={scrollBoxRef}
        className={`relative rounded-xl bg-[#0B0D10] border border-[#232833] px-4 py-6 overflow-y-auto scroll-smooth ${
          expanded ? 'h-96' : 'h-60'
        }`}
      >
        {!activeTrack ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-2 text-slate-400 text-xs">
            <Music2 className="w-6 h-6 text-amber-400/70" />
            <p>
              Select any song card below and press Preview or Full Song to load live LRCLIB lyrics
              {effectiveLanguage !== 'auto' ? ` in ${requestedLangOption.label}` : ''}.
            </p>
          </div>
        ) : loading ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-2 text-slate-400 text-xs">
            <Loader2 className="w-6 h-6 text-amber-400 animate-spin" />
            <p>
              Matching timestamped LRC lyrics for &ldquo;{activeTrack.title}&rdquo;
              {effectiveLanguage !== 'auto' ? ` (${requestedLangOption.label})` : ''}...
            </p>
          </div>
        ) : fetchError ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-2 text-rose-300 text-xs">
            <p>{fetchError}</p>
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="px-3 py-1.5 rounded-lg bg-[#1B2028] border border-[#2A313E] text-amber-300"
            >
              Retry Lyrics Lookup
            </button>
          </div>
        ) : lyricsData?.filteredOutByLanguage ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-3 text-slate-300 text-xs px-4">
            <Globe className="w-6 h-6 text-amber-400" />
            <div className="space-y-1 max-w-md">
              <p className="font-semibold text-slate-100">
                No native {requestedLangOption.label} lyrics found for &ldquo;{activeTrack.title}&rdquo;.
              </p>
              <p className="text-slate-400">
                {lyricsData.languageNotice ||
                  `Native lyrics detected in ${lyricsData.originalLanguageLabel || 'another language'}.`}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => handleToggleStrict(false)}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold transition-colors"
              >
                Request {requestedLangOption.label} Adaptation
              </button>
              <button
                type="button"
                onClick={() => handleSelectLanguage('auto')}
                className="px-3 py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-slate-200 font-medium"
              >
                Show Original ({lyricsData.originalLanguageLabel || 'Auto'})
              </button>
            </div>
          </div>
        ) : effectiveSyncedLines.length > 0 ? (
          <div dir={activeRtl ? 'rtl' : 'ltr'} className="space-y-2.5 text-center py-8">
            {effectiveSyncedLines.map((line, idx) => {
              const isActive = idx === activeLineIdx;
              const isPast = activeLineIdx >= 0 && idx < activeLineIdx;
              return (
                <button
                  key={`${line.timeSec}_${idx}`}
                  ref={(el) => {
                    lineRefs.current[idx] = el;
                  }}
                  type="button"
                  onClick={() => onSeek?.(line.timeSec)}
                  className={`w-full text-center transition-all duration-300 py-2 px-4 rounded-xl flex items-center justify-center gap-2.5 ${
                    isActive
                      ? 'text-amber-200 font-display font-bold text-base sm:text-xl bg-amber-500/15 border border-amber-500/45 shadow-lg'
                      : isPast
                      ? 'text-slate-500 text-xs sm:text-sm hover:text-slate-300'
                      : 'text-slate-400 text-sm sm:text-base hover:text-slate-100 hover:bg-[#13161B]'
                  }`}
                  title={`Jump playback to ${formatTs(line.timeSec)}`}
                >
                  <span className="font-mono text-[10px] text-slate-500 tabular-nums shrink-0">
                    {formatTs(line.timeSec)}
                  </span>
                  <span>{line.text}</span>
                </button>
              );
            })}
          </div>
        ) : plainLines.length > 0 ? (
          <div dir={activeRtl ? 'rtl' : 'ltr'} className="space-y-2 text-center max-w-xl mx-auto">
            {plainLines.map((text, idx) => (
              <p key={idx} className="text-sm text-slate-300 leading-relaxed">
                {text}
              </p>
            ))}
          </div>
        ) : lyricsData?.instrumental ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-2 text-slate-400 text-xs">
            <Music2 className="w-6 h-6 text-purple-400" />
            <p>Instrumental release — no vocal lyrics exist for "{activeTrack.title}".</p>
          </div>
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-center gap-2 text-slate-400 text-xs">
            <p>
              No public LRCLIB lyrics entry was found for "{activeTrack.title}" by {activeTrack.artist}.
            </p>
            <p className="text-[11px] text-slate-500">
              Tip: Open the Full Song stream drawer to watch the official YouTube Lyrics Video when available.
            </p>
          </div>
        )}
      </div>

      {/* Footer Sync Telemetry */}
      <div className="flex items-center justify-between text-xs font-mono text-slate-400 tabular-nums">
        <span className="text-amber-400">
          {formatTs(currentTime)} / {formatTs(effectiveDuration)}
        </span>
        <div className="flex-1 mx-4 h-1.5 rounded-full bg-[#0B0D10] overflow-hidden">
          <div
            className="h-full bg-amber-500 transition-all duration-150"
            style={{ width: `${Math.min(100, (currentTime / effectiveDuration) * 100)}%` }}
          />
        </div>
        <span>
          {!activeTrack
            ? 'Idle'
            : syncedLines.length > 0
            ? `${isPlaying ? 'Following Playback' : 'Paused'} · Tap any line to seek`
            : 'Audio Timecode Active'}
        </span>
      </div>
    </div>
  );
}
