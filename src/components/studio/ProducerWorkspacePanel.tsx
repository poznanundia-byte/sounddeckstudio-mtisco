import { useMemo, useState } from 'react';
import {
  Briefcase,
  Sliders,
  Mic,
  Library,
  Activity,
  Sparkles,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Download,
  CheckCircle2,
  Circle,
  Play,
  Layers,
  Music2,
  ListChecks,
} from 'lucide-react';
import { GENRE_KITS, getGenreKit, type GenreKitId } from '../../audio/genreKits';
import type {
  ProducerArrangementSection,
  ProducerChecklistItem,
  ProducerSectionEnergy,
  ProducerSessionPlan,
  StudioWorkspaceView,
} from '../../types/studioPro';

interface ProducerWorkspacePanelProps {
  projectTitle: string;
  genre: string;
  bpm: number;
  musicalKey: string;
  timeSignature: '4/4' | '3/4' | '6/8';
  kitPreset: GenreKitId;
  producerPlan: ProducerSessionPlan;
  onChangeProducerPlan: (next: ProducerSessionPlan) => void;
  onApplyStudioSetup: (params: {
    kitId: GenreKitId;
    bpm: number;
    musicalKey: string;
    genre: string;
  }) => void;
  onNavigateView: (view: StudioWorkspaceView) => void;
  onAppendLyricsCue: (cueText: string) => void;
  onStatusMessage: (msg: string) => void;
}

const ENERGY_COLORS: Record<ProducerSectionEnergy, string> = {
  intro: 'bg-slate-600/35 border-slate-500/40 text-slate-200',
  low: 'bg-sky-500/20 border-sky-500/40 text-sky-200',
  build: 'bg-amber-500/20 border-amber-500/40 text-amber-200',
  drop: 'bg-purple-600/30 border-purple-500/50 text-purple-200',
  peak: 'bg-emerald-500/25 border-emerald-500/45 text-emerald-200',
  outro: 'bg-slate-700/40 border-slate-600/40 text-slate-300',
};

const QUICK_CUE_CHIPS = [
  '808 + Kick Drop',
  'Isukuti + Kayamba',
  'Nyatiti Riff',
  'Orutu Melody',
  'Log Drum Bounce',
  'Kora / Guitar Lick',
  'Muted Breakdown',
  'Brass Stab Hit',
];

const ARRANGEMENT_TEMPLATES: {
  id: string;
  label: string;
  subtitle: string;
  recommendedKit: GenreKitId;
  sections: Omit<ProducerArrangementSection, 'id'>[];
}[] = [
  {
    id: 'kenya_club',
    label: 'Kenya Gengetone / Kapuka Cut',
    subtitle: 'Hook-first 64-bar Nairobi club structure',
    recommendedKit: 'gengetone',
    sections: [
      { name: 'Intro / Producer Tag', bars: 4, energy: 'intro', instrumentCues: 'Pluck + Matatu Horn + Filter Rise', vocalDirection: 'Artist shoutout & ad-libs' },
      { name: 'Chorus / Hook 1', bars: 8, energy: 'drop', instrumentCues: '808 + Dembow Snare + Bounce Log', vocalDirection: 'High-energy unison chant + doubles' },
      { name: 'Verse 1', bars: 16, energy: 'build', instrumentCues: 'Kick + Rimshot + Sub Bass pocket', vocalDirection: 'Tight Sheng/Swahili rhythmic pocket' },
      { name: 'Chorus / Hook 2', bars: 8, energy: 'peak', instrumentCues: 'Full Kit + Kayamba + Brass Stabs', vocalDirection: 'Lead + octave hype ad-libs' },
      { name: 'Verse 2', bars: 16, energy: 'build', instrumentCues: 'Strip snare bars 1-4 then full drop', vocalDirection: 'Switch flow cadence on bar 9' },
      { name: 'Final Hook & Outro', bars: 12, energy: 'outro', instrumentCues: 'Full groove fade with DJ Rewind FX', vocalDirection: 'Outro chants & crowd call' },
    ],
  },
  {
    id: 'benga_mugithi',
    label: 'Kenyan Benga / Mugithi Live',
    subtitle: 'Guitar & Nyatiti intro + Sebene instrumental peak',
    recommendedKit: 'benga',
    sections: [
      { name: 'Guitar & Nyatiti Intro', bars: 8, energy: 'intro', instrumentCues: 'Nyatiti + Kayamba + Walking Bass', vocalDirection: 'Warm spoken intro / greeting' },
      { name: 'Verse 1', bars: 16, energy: 'low', instrumentCues: 'Benga Kit + Orutu counter-melody', vocalDirection: 'Storytelling lead, clean breath space' },
      { name: 'Chorus', bars: 8, energy: 'drop', instrumentCues: 'Full Benga snare + Horn stabs', vocalDirection: 'Two-part call-and-response harmony' },
      { name: 'Instrumental Sebene / Solo', bars: 16, energy: 'peak', instrumentCues: 'Isukuti + Nyatiti lead + Rimshot', vocalDirection: 'Dance cue & hype shouts' },
      { name: 'Verse 2', bars: 16, energy: 'build', instrumentCues: 'Kick + Bass + Guitar chords', vocalDirection: 'Lift vocal intensity into hook' },
      { name: 'Chorus & Fade Outro', bars: 12, energy: 'outro', instrumentCues: 'Full band vamps out', vocalDirection: 'Repeat hook refrain 4x' },
    ],
  },
  {
    id: 'afro_amapiano',
    label: 'Afrobeats / Amapiano Radio',
    subtitle: 'Groove-driven build into deep Log Drum drop',
    recommendedKit: 'amapiano',
    sections: [
      { name: 'Atmospheric Intro', bars: 8, energy: 'intro', instrumentCues: 'Rhodes Chords + Shaker + Kalimba', vocalDirection: 'Soft melodic hums' },
      { name: 'Verse 1', bars: 16, energy: 'low', instrumentCues: 'Rimshot + Light Shaker + Sub pulse', vocalDirection: 'Intimate relaxed pocket' },
      { name: 'Pre-Chorus Build', bars: 8, energy: 'build', instrumentCues: 'Snare roll + Talking Drum fills', vocalDirection: 'Stack harmonies up 3rd/5th' },
      { name: 'Log Drum Chorus', bars: 8, energy: 'peak', instrumentCues: 'Heavy Log Drum + 808 + Kora/Pluck', vocalDirection: 'Catchy hook + whisper ad-libs' },
      { name: 'Verse 2 / Groove Break', bars: 16, energy: 'drop', instrumentCues: 'Keep shakers & sparse log hits', vocalDirection: 'Syncopated melody variation' },
      { name: 'Final Drop & Outro', bars: 12, energy: 'outro', instrumentCues: 'Log Drum solo + Rhodes tail', vocalDirection: 'Harmonized outro fade' },
    ],
  },
  {
    id: 'global_drill_trap',
    label: 'Global Drill / Trap Session',
    subtitle: 'Dark melodic intro into 808 slide hook & verses',
    recommendedKit: 'drill',
    sections: [
      { name: 'Dark Melodic Intro', bars: 4, energy: 'intro', instrumentCues: 'Minor Piano + Vocal Chop + Half-time Hat', vocalDirection: 'Producer tag & breath count-in' },
      { name: 'Hook', bars: 8, energy: 'peak', instrumentCues: 'Sliding 808 + Counter Snare + Triplet Hats', vocalDirection: 'Punchy double-tracked hook' },
      { name: 'Verse 1', bars: 16, energy: 'drop', instrumentCues: 'Strip piano bars 9-12 for vocal focus', vocalDirection: 'Sharp consonant delivery' },
      { name: 'Hook 2', bars: 8, energy: 'peak', instrumentCues: 'Full 808 slide + Brass impact', vocalDirection: 'Add hype pan L/R ad-libs' },
      { name: 'Verse 2', bars: 16, energy: 'build', instrumentCues: 'Beat cut on bar 4 into slam drop', vocalDirection: 'Double-time pocket switch' },
      { name: 'Outro', bars: 8, energy: 'outro', instrumentCues: 'Low-pass filter sweep on beat', vocalDirection: 'Spoken sign-off' },
    ],
  },
];

const SESSION_LANGUAGES = [
  'Sheng / Kiswahili',
  'Kiswahili / English',
  'English',
  'Dholuo / Kiswahili',
  'Kikuyu / English',
  'Patois / Afrobeats',
  'French / Lingala',
  'Spanish / Latin',
  'Hindi / Punjabi',
  'Arabic / Multilingual',
];

const KEY_OPTIONS = [
  'A minor',
  'C minor',
  'D minor',
  'E minor',
  'F minor',
  'F# minor',
  'G minor',
  'C major',
  'G major',
  'D major',
  'F major',
  'Bb major',
];

export function ProducerWorkspacePanel({
  projectTitle,
  genre,
  bpm,
  musicalKey,
  timeSignature,
  kitPreset,
  producerPlan,
  onChangeProducerPlan,
  onApplyStudioSetup,
  onNavigateView,
  onAppendLyricsCue,
  onStatusMessage,
}: ProducerWorkspacePanelProps) {
  const [draftKitId, setDraftKitId] = useState<GenreKitId>(kitPreset);
  const [draftBpm, setDraftBpm] = useState<number>(bpm);
  const [draftKey, setDraftKey] = useState<string>(musicalKey);
  const [newTaskLabel, setNewTaskLabel] = useState('');
  const [newTaskPhase, setNewTaskPhase] = useState<ProducerChecklistItem['phase']>('creation');
  const [newTaskOwner, setNewTaskOwner] = useState<ProducerChecklistItem['owner']>('Producer');

  const beatsPerBar = timeSignature === '3/4' ? 3 : timeSignature === '6/8' ? 6 : 4;
  const barDurationSec = (60 / Math.max(40, bpm)) * (timeSignature === '6/8' ? 0.5 : 1) * beatsPerBar;

  const totalBars = useMemo(
    () => producerPlan.sections.reduce((sum, s) => sum + Math.max(1, s.bars), 0),
    [producerPlan.sections]
  );

  const estimatedDurationLabel = useMemo(() => {
    const totalSec = Math.round(totalBars * barDurationSec);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  }, [totalBars, barDurationSec]);

  const completedChecklistCount = useMemo(
    () => producerPlan.checklist.filter((c) => c.done).length,
    [producerPlan.checklist]
  );

  const updatePlan = (patch: Partial<ProducerSessionPlan>) => {
    onChangeProducerPlan({
      ...producerPlan,
      ...patch,
      updatedAtIso: new Date().toISOString(),
    });
  };

  const handleApplyTemplate = (tplId: string) => {
    const tpl = ARRANGEMENT_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    const kit = getGenreKit(tpl.recommendedKit);
    setDraftKitId(kit.id);
    setDraftBpm(kit.bpm);
    updatePlan({
      sections: tpl.sections.map((sec, i) => ({
        ...sec,
        id: `sec_${Date.now()}_${i}`,
      })),
    });
    onApplyStudioSetup({
      kitId: kit.id,
      bpm: kit.bpm,
      musicalKey: draftKey,
      genre: kit.genreLabel,
    });
    onStatusMessage(`Loaded "${tpl.label}" arrangement & synced ${kit.name} (${kit.bpm} BPM).`);
  };

  const handleUpdateSection = (
    id: string,
    patch: Partial<ProducerArrangementSection>
  ) => {
    updatePlan({
      sections: producerPlan.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    });
  };

  const handleMoveSection = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= producerPlan.sections.length) return;
    const copy = [...producerPlan.sections];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    updatePlan({ sections: copy });
  };

  const handleAddSection = () => {
    const next: ProducerArrangementSection = {
      id: `sec_${Date.now()}`,
      name: `New Section ${producerPlan.sections.length + 1}`,
      bars: 8,
      energy: 'build',
      instrumentCues: '808 + Percussive Groove',
      vocalDirection: 'Lead melody + backing layer',
    };
    updatePlan({ sections: [...producerPlan.sections, next] });
  };

  const handleDeleteSection = (id: string) => {
    if (producerPlan.sections.length <= 1) return;
    updatePlan({
      sections: producerPlan.sections.filter((s) => s.id !== id),
    });
  };

  const handleToggleTask = (id: string) => {
    updatePlan({
      checklist: producerPlan.checklist.map((item) =>
        item.id === id ? { ...item, done: !item.done } : item
      ),
    });
  };

  const handleAddChecklistTask = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTaskLabel.trim();
    if (!trimmed) return;
    const item: ProducerChecklistItem = {
      id: `chk_${Date.now()}`,
      phase: newTaskPhase,
      label: trimmed,
      done: false,
      owner: newTaskOwner,
    };
    updatePlan({ checklist: [...producerPlan.checklist, item] });
    setNewTaskLabel('');
  };

  const handleExportSessionSheet = () => {
    const lines = [
      `SOUNDDECK PRODUCER SESSION SHEET`,
      `========================================`,
      `Project: ${projectTitle}`,
      `Artist: ${producerPlan.artistName || 'TBD'} | Producer: ${producerPlan.producerName || 'TBD'}`,
      `Goal: ${producerPlan.sessionGoal} | Language: ${producerPlan.language}`,
      `Genre / Kit: ${genre} (${getGenreKit(kitPreset).name}) | BPM: ${bpm} | Key: ${musicalKey} | Sig: ${timeSignature}`,
      `Estimated Length: ${estimatedDurationLabel} (${totalBars} bars)`,
      ``,
      `CREATIVE VISION:`,
      producerPlan.creativeVision || 'N/A',
      ``,
      `REFERENCE TRACKS / VIBE:`,
      producerPlan.referenceTracks || 'N/A',
      ``,
      `SONG ARRANGEMENT ROADMAP:`,
      ...producerPlan.sections.map(
        (s, idx) =>
          `${idx + 1}. ${s.name} [${s.bars} bars · ${s.energy.toUpperCase()}]\n   Instruments: ${s.instrumentCues}\n   Vocal Direction: ${s.vocalDirection}`
      ),
      ``,
      `PRODUCTION CHECKLIST (${completedChecklistCount}/${producerPlan.checklist.length} done):`,
      ...producerPlan.checklist.map(
        (c) => `[${c.done ? 'x' : ' '}] (${c.phase.toUpperCase()} - ${c.owner}) ${c.label}`
      ),
      ``,
      `ARTIST SESSION NOTES:`,
      producerPlan.artistFeedbackNotes || 'None yet.',
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(projectTitle || 'session').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-producer-sheet.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    onStatusMessage('Exported Producer Session Sheet (.txt) for your artist session.');
  };

  return (
    <div className="space-y-5">
      {/* Top Producer Command Banner */}
      <div className="rounded-xl bg-[#0F1219] border border-slate-800/90 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-purple-400">
            <Briefcase className="w-3.5 h-3.5" />
            <span>Producer Hub · Artist Planning &amp; Production Desk</span>
          </div>
          <h3 className="font-display text-xl font-bold text-slate-100">
            Co-Create With Artists: Plan Structure, Kits, Vocals &amp; Mix
          </h3>
          <p className="text-xs text-slate-400">
            Align creative vision, lock Kenyan &amp; global drum kits, map bar-by-bar arrangements, cue vocal takes, and track session readiness.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="px-3 py-1.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs font-mono text-sky-300 tabular-nums">
            {totalBars} Bars · ~{estimatedDurationLabel}
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs font-mono text-emerald-300 tabular-nums">
            {completedChecklistCount}/{producerPlan.checklist.length} Tasks Ready
          </div>
          <button
            type="button"
            onClick={handleExportSessionSheet}
            className="px-3 py-1.5 rounded-lg bg-[#151923] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-sky-400" />
            <span>Export Session Sheet</span>
          </button>
        </div>
      </div>

      {/* 1. Artist Brief + Kit/Tempo Sync */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 rounded-xl bg-[#0F1219] border border-slate-800/80 p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
            <div className="flex items-center gap-2">
              <Music2 className="w-4 h-4 text-sky-400" />
              <h4 className="font-display text-base font-semibold text-slate-100">
                1. Artist &amp; Producer Pre-Production Brief
              </h4>
            </div>
            <span className="text-[11px] font-mono text-slate-400">Auto-saved with session</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Artist Name / Act</span>
              <input
                type="text"
                value={producerPlan.artistName}
                onChange={(e) => updatePlan({ artistName: e.target.value })}
                placeholder="e.g. Toxic Lyrikali / Featured Vocalist"
                className="w-full px-3 py-2 rounded-lg bg-[#090B10] border border-slate-800 text-slate-100 focus:outline-none focus:border-purple-500"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">Lead Producer</span>
              <input
                type="text"
                value={producerPlan.producerName}
                onChange={(e) => updatePlan({ producerName: e.target.value })}
                placeholder="Your producer tag / name"
                className="w-full px-3 py-2 rounded-lg bg-[#090B10] border border-slate-800 text-slate-100 focus:outline-none focus:border-purple-500"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">Session Goal</span>
              <select
                value={producerPlan.sessionGoal}
                onChange={(e) =>
                  updatePlan({
                    sessionGoal: e.target.value as ProducerSessionPlan['sessionGoal'],
                  })
                }
                className="w-full px-3 py-2 rounded-lg bg-[#090B10] border border-slate-800 text-slate-100"
              >
                <option value="Single Release">Single Release</option>
                <option value="EP Track">EP / Album Track</option>
                <option value="Beat Lease">Custom Beat &amp; Hook Demo</option>
                <option value="Live Acoustic / Band">Live Band / Acoustic Session</option>
                <option value="Remix">Club / Radio Remix</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">Vocal Language &amp; Style</span>
              <select
                value={producerPlan.language}
                onChange={(e) => updatePlan({ language: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-[#090B10] border border-slate-800 text-slate-100"
              >
                {SESSION_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="text-slate-400">Creative Vision, Story &amp; Sonic Direction</span>
            <textarea
              rows={3}
              value={producerPlan.creativeVision}
              onChange={(e) => updatePlan({ creativeVision: e.target.value })}
              placeholder="Describe the story, hook energy, cultural instruments (e.g. Nyatiti + Isukuti + heavy 808), and vocal emotion..."
              className="w-full px-3 py-2 rounded-lg bg-[#090B10] border border-slate-800 text-slate-100 focus:outline-none focus:border-purple-500 resize-y"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="text-slate-400">Reference Tracks / Tempo &amp; Mix Vibe</span>
            <input
              type="text"
              value={producerPlan.referenceTracks}
              onChange={(e) => updatePlan({ referenceTracks: e.target.value })}
              placeholder="e.g. Nairobi Gengetone bounce meets Lagos Afrobeats guitar sheen"
              className="w-full px-3 py-2 rounded-lg bg-[#090B10] border border-slate-800 text-slate-100 focus:outline-none focus:border-purple-500"
            />
          </label>
        </div>

        {/* Studio Kit, Tempo & Creation Launchpad */}
        <div className="xl:col-span-5 rounded-xl bg-[#0F1219] border border-slate-800/80 p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-purple-400" />
                <h4 className="font-display text-base font-semibold text-slate-100">
                  Beat Kit &amp; Creation Launchpad
                </h4>
              </div>
              <span className="text-[11px] font-mono text-purple-300">
                {GENRE_KITS.length} Kits
              </span>
            </div>

            <div className="space-y-2.5 text-xs">
              <label className="block space-y-1">
                <span className="text-slate-400">Select Kenyan or Global Drum Kit</span>
                <select
                  value={draftKitId}
                  onChange={(e) => {
                    const kit = getGenreKit(e.target.value);
                    setDraftKitId(kit.id);
                    setDraftBpm(kit.bpm);
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-[#090B10] border border-slate-800 text-slate-100"
                >
                  <optgroup label="Kenya Kits (Gengetone · Benga · Kapuka · Mugithi · Ohangla · Chakacha · Drill · Gospel)">
                    {GENRE_KITS.filter((k) => k.regionGroup === 'kenya').map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name} ({k.bpm} BPM · {k.regionTag})
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Africa & Caribbean Kits">
                    {GENRE_KITS.filter((k) => k.regionGroup === 'africa_caribbean').map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name} ({k.bpm} BPM · {k.regionTag})
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Global Producer Kits">
                    {GENRE_KITS.filter((k) => k.regionGroup === 'global').map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name} ({k.bpm} BPM · {k.regionTag})
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="text-slate-400">Session BPM</span>
                  <input
                    type="number"
                    min={40}
                    max={240}
                    value={draftBpm}
                    onChange={(e) =>
                      setDraftBpm(Math.max(40, Math.min(240, Number(e.target.value) || 106)))
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#090B10] border border-slate-800 text-slate-100 font-mono"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-slate-400">Musical Key</span>
                  <select
                    value={draftKey}
                    onChange={(e) => setDraftKey(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#090B10] border border-slate-800 text-slate-100"
                  >
                    {KEY_OPTIONS.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <button
                type="button"
                onClick={() => {
                  const chosen = getGenreKit(draftKitId);
                  onApplyStudioSetup({
                    kitId: chosen.id,
                    bpm: draftBpm,
                    musicalKey: draftKey,
                    genre: chosen.genreLabel,
                  });
                  onStatusMessage(
                    `Loaded "${chosen.name}" kit (${draftBpm} BPM · ${draftKey}) into Multitrack DAW.`
                  );
                }}
                className="w-full py-2.5 px-3 rounded-lg bg-gradient-to-r from-purple-600 to-sky-500 hover:from-purple-500 hover:to-sky-400 text-white font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Apply Kit, BPM &amp; Key to DAW</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/80 text-xs">
            <button
              type="button"
              onClick={() => onNavigateView('daw')}
              className="p-2.5 rounded-lg bg-[#151923] hover:bg-[#1C2230] border border-slate-800 text-left"
            >
              <div className="font-semibold text-purple-300 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" />
                <span>32-Pad DAW</span>
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">Assign pads &amp; sequence</div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateView('vocal_stems')}
              className="p-2.5 rounded-lg bg-[#151923] hover:bg-[#1C2230] border border-slate-800 text-left"
            >
              <div className="font-semibold text-sky-300 flex items-center gap-1.5">
                <Mic className="w-3.5 h-3.5" />
                <span>Vocal Booth</span>
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">Record artist takes</div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateView('african_library')}
              className="p-2.5 rounded-lg bg-[#151923] hover:bg-[#1C2230] border border-slate-800 text-left"
            >
              <div className="font-semibold text-amber-300 flex items-center gap-1.5">
                <Library className="w-3.5 h-3.5" />
                <span>African Sounds</span>
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">Drop regional stems</div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateView('mastering')}
              className="p-2.5 rounded-lg bg-[#151923] hover:bg-[#1C2230] border border-slate-800 text-left"
            >
              <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5" />
                <span>Mix &amp; Master</span>
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">Export WAV / Stems</div>
            </button>
          </div>
        </div>
      </div>

      {/* 2. Song Arrangement & Section Planner */}
      <div className="rounded-xl bg-[#0F1219] border border-slate-800/80 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <div>
            <h4 className="font-display text-base font-semibold text-slate-100">
              2. Song Arrangement &amp; Artist Cue Map ({totalBars} Bars · ~{estimatedDurationLabel})
            </h4>
            <p className="text-[11px] text-slate-400">
              Plan every drop, drum pocket, and vocal direction before hitting record with the artist.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {ARRANGEMENT_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleApplyTemplate(tpl.id)}
                title={tpl.subtitle}
                className="px-2.5 py-1.5 rounded-lg bg-[#090B10] hover:bg-[#151923] border border-slate-800 text-[11px] font-medium text-slate-200 whitespace-nowrap"
              >
                {tpl.label}
              </button>
            ))}
          </div>
        </div>

        {/* Proportional Bar Energy Visual Strip */}
        <div className="flex items-stretch gap-1 overflow-x-auto pb-1">
          {producerPlan.sections.map((sec) => {
            const pct = Math.max(8, Math.round((sec.bars / Math.max(1, totalBars)) * 100));
            return (
              <div
                key={sec.id}
                style={{ width: `${pct}%`, minWidth: '88px' }}
                className={`px-2.5 py-2 rounded-lg border text-left shrink-0 ${ENERGY_COLORS[sec.energy]}`}
              >
                <div className="text-[11px] font-semibold truncate">{sec.name}</div>
                <div className="text-[10px] font-mono opacity-80 tabular-nums">
                  {sec.bars} bars · {sec.energy.toUpperCase()}
                </div>
              </div>
            );
          })}
        </div>

        {/* Editable Section Rows */}
        <div className="space-y-2.5">
          {producerPlan.sections.map((sec, idx) => (
            <div
              key={sec.id}
              className="p-3 rounded-lg bg-[#090B10] border border-slate-800/90 grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-start text-xs"
            >
              <div className="lg:col-span-3 space-y-1">
                <span className="text-[10px] font-mono text-slate-500">Section {idx + 1}</span>
                <input
                  type="text"
                  value={sec.name}
                  onChange={(e) => handleUpdateSection(sec.id, { name: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded bg-[#151923] border border-slate-800 text-slate-100 font-semibold"
                />
              </div>

              <div className="lg:col-span-2 grid grid-cols-2 gap-1.5">
                <label className="space-y-1">
                  <span className="text-[10px] font-mono text-slate-500">Bars</span>
                  <input
                    type="number"
                    min={1}
                    max={64}
                    value={sec.bars}
                    onChange={(e) =>
                      handleUpdateSection(sec.id, {
                        bars: Math.max(1, Math.min(64, Number(e.target.value) || 4)),
                      })
                    }
                    className="w-full px-2 py-1.5 rounded bg-[#151923] border border-slate-800 text-slate-100 font-mono"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[10px] font-mono text-slate-500">Energy</span>
                  <select
                    value={sec.energy}
                    onChange={(e) =>
                      handleUpdateSection(sec.id, {
                        energy: e.target.value as ProducerSectionEnergy,
                      })
                    }
                    className="w-full px-1.5 py-1.5 rounded bg-[#151923] border border-slate-800 text-slate-100"
                  >
                    <option value="intro">Intro</option>
                    <option value="low">Low</option>
                    <option value="build">Build</option>
                    <option value="drop">Drop</option>
                    <option value="peak">Peak</option>
                    <option value="outro">Outro</option>
                  </select>
                </label>
              </div>

              <div className="lg:col-span-3 space-y-1">
                <span className="text-[10px] font-mono text-slate-500">Beat &amp; Pad Cues</span>
                <input
                  type="text"
                  value={sec.instrumentCues}
                  onChange={(e) => handleUpdateSection(sec.id, { instrumentCues: e.target.value })}
                  placeholder="Instruments / drum pads active"
                  className="w-full px-2.5 py-1.5 rounded bg-[#151923] border border-slate-800 text-slate-200"
                />
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {QUICK_CUE_CHIPS.slice(0, 4).map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() =>
                        handleUpdateSection(sec.id, {
                          instrumentCues: sec.instrumentCues
                            ? `${sec.instrumentCues}, ${chip}`
                            : chip,
                        })
                      }
                      className="px-1.5 py-0.5 rounded bg-[#151923] hover:bg-slate-800 text-[9px] text-slate-400 hover:text-sky-300"
                    >
                      + {chip}
                    </button>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-3 space-y-1">
                <span className="text-[10px] font-mono text-slate-500">Artist Vocal Coaching Cue</span>
                <input
                  type="text"
                  value={sec.vocalDirection}
                  onChange={(e) => handleUpdateSection(sec.id, { vocalDirection: e.target.value })}
                  placeholder="Delivery, doubles, harmony cues"
                  className="w-full px-2.5 py-1.5 rounded bg-[#151923] border border-slate-800 text-slate-200"
                />
              </div>

              <div className="lg:col-span-1 flex lg:flex-col items-center justify-end gap-1 pt-3">
                <button
                  type="button"
                  onClick={() => handleMoveSection(idx, -1)}
                  disabled={idx === 0}
                  className="p-1.5 rounded bg-[#151923] hover:bg-slate-800 text-slate-400 disabled:opacity-30"
                  title="Move Section Up"
                >
                  <ArrowUp className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => handleMoveSection(idx, 1)}
                  disabled={idx === producerPlan.sections.length - 1}
                  className="p-1.5 rounded bg-[#151923] hover:bg-slate-800 text-slate-400 disabled:opacity-30"
                  title="Move Section Down"
                >
                  <ArrowDown className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteSection(sec.id)}
                  disabled={producerPlan.sections.length <= 1}
                  className="p-1.5 rounded bg-[#151923] hover:bg-red-950/60 text-slate-400 hover:text-red-300 disabled:opacity-30"
                  title="Delete Section"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={handleAddSection}
            className="px-3 py-1.5 rounded-lg bg-[#151923] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5 text-sky-400" />
            <span>Add Song Section</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const outline = producerPlan.sections
                  .map(
                    (s) =>
                      `[${s.name.toUpperCase()} - ${s.bars} bars (${s.vocalDirection})]\n`
                  )
                  .join('\n');
                onAppendLyricsCue(outline);
                onStatusMessage('Copied song arrangement skeleton into project lyrics cue sheet.');
              }}
              className="px-3 py-1.5 rounded-lg bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/40 text-xs font-medium text-purple-200 flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Send Section Outline to Lyrics Cue</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigateView('assistant_collab')}
              className="px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-xs font-medium text-sky-200"
            >
              Open AI Co-Writer &amp; Splits
            </button>
          </div>
        </div>
      </div>

      {/* 3. Production Checklist & Artist Feedback Log */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 rounded-xl bg-[#0F1219] border border-slate-800/80 p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
            <div className="flex items-center gap-2">
              <ListChecks className="w-4 h-4 text-emerald-400" />
              <h4 className="font-display text-base font-semibold text-slate-100">
                3. Production &amp; Artist Session Checklist
              </h4>
            </div>
            <span className="text-xs font-mono text-emerald-300 tabular-nums">
              {completedChecklistCount}/{producerPlan.checklist.length} Done
            </span>
          </div>

          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {producerPlan.checklist.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#090B10] border border-slate-800/80 text-xs"
              >
                <button
                  type="button"
                  onClick={() => handleToggleTask(item.id)}
                  className="flex items-center gap-2.5 text-left flex-1 min-w-0"
                >
                  {item.done ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <Circle className="w-4 h-4 text-slate-500 shrink-0" />
                  )}
                  <span
                    className={`truncate ${
                      item.done ? 'line-through text-slate-500' : 'text-slate-200'
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="px-2 py-0.5 rounded bg-[#151923] text-[10px] font-mono text-sky-300 uppercase">
                    {item.phase}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[#151923] text-[10px] font-mono text-purple-300">
                    {item.owner}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updatePlan({
                        checklist: producerPlan.checklist.filter((c) => c.id !== item.id),
                      })
                    }
                    className="p-1 text-slate-500 hover:text-red-400"
                    title="Remove Task"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddChecklistTask} className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="text"
              value={newTaskLabel}
              onChange={(e) => setNewTaskLabel(e.target.value)}
              placeholder="Add production task (e.g. Track Chorus Harmonies)..."
              className="flex-1 min-w-[180px] px-3 py-2 rounded-lg bg-[#090B10] border border-slate-800 text-slate-100 focus:outline-none focus:border-purple-500"
            />
            <select
              value={newTaskPhase}
              onChange={(e) =>
                setNewTaskPhase(e.target.value as ProducerChecklistItem['phase'])
              }
              className="px-2.5 py-2 rounded-lg bg-[#090B10] border border-slate-800 text-slate-200"
            >
              <option value="planning">Planning</option>
              <option value="creation">Creation</option>
              <option value="recording">Recording</option>
              <option value="mixing">Mixing</option>
            </select>
            <select
              value={newTaskOwner}
              onChange={(e) =>
                setNewTaskOwner(e.target.value as ProducerChecklistItem['owner'])
              }
              className="px-2.5 py-2 rounded-lg bg-[#090B10] border border-slate-800 text-slate-200"
            >
              <option value="Producer">Producer</option>
              <option value="Artist">Artist</option>
              <option value="Both">Both</option>
            </select>
            <button
              type="submit"
              className="px-3 py-2 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 font-semibold"
            >
              Add Task
            </button>
          </form>
        </div>

        <div className="xl:col-span-5 rounded-xl bg-[#0F1219] border border-slate-800/80 p-5 space-y-3 flex flex-col justify-between">
          <div className="space-y-2">
            <h4 className="font-display text-base font-semibold text-slate-100">
              Artist Session Notes &amp; Vocal Takes Log
            </h4>
            <p className="text-[11px] text-slate-400">
              Capture mix revisions, lyric punch-ins, key changes, and mic chain preferences from the booth.
            </p>
            <textarea
              rows={8}
              value={producerPlan.artistFeedbackNotes}
              onChange={(e) => updatePlan({ artistFeedbackNotes: e.target.value })}
              placeholder="e.g. Take 3 is the keeper on Hook 1. Boost 3kHz presence +4dB on Verse 2 ad-libs. Swap rimshot in Bridge for Isukuti..."
              className="w-full px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-purple-500 resize-y"
            />
          </div>
          <div className="text-[11px] font-mono text-slate-500 flex items-center justify-between pt-2 border-t border-slate-800/80">
            <span>Saved inside active Studio Session</span>
            <span>Updated {new Date(producerPlan.updatedAtIso).toLocaleTimeString()}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
