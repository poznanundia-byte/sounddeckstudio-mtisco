import React, { useState } from 'react';
import { Sliders, X, Sparkles, Layers, Palette, Plus, Check } from 'lucide-react';
import { DRUM_PADS, type DrumPadId, type DrumPadConfig } from '../../audio/studioAudio';

export interface PadAdsrSettings {
  attack: number; // 0.001 to 0.5s
  decay: number;  // 0.01 to 1.0s
  sustain: number; // 0.0 to 1.0
  release: number; // 0.01 to 2.0s
}

export interface PadGroupConfig {
  id: string;
  name: string;
  color: string;
  padIds: DrumPadId[];
}

export const PAD_GROUP_COLORS: string[] = [
  '#F59E0B', // Amber
  '#38BDF8', // Sky
  '#10B981', // Emerald
  '#A855F7', // Purple
  '#EC4899', // Pink
  '#F43F5E', // Rose
];

export const DEFAULT_PAD_GROUPS: PadGroupConfig[] = [
  {
    id: 'group_drums_bass',
    name: 'Kicks, Bass & Low-End',
    color: '#F59E0B',
    padIds: ['kick808', 'logDrum', 'subBass', 'isukuti', 'talkingDrum', 'taiko'],
  },
  {
    id: 'group_snares_hats',
    name: 'Snares, Claps & Hats',
    color: '#38BDF8',
    padIds: ['snare', 'clap', 'hihatClosed', 'hihatOpen', 'rimshot', 'shaker', 'kayamba', 'djembe'],
  },
  {
    id: 'group_world_percs',
    name: 'World & Acoustic Percs',
    color: '#10B981',
    padIds: ['udu', 'tabla', 'darbuka', 'steelpan', 'marimba', 'mbira'],
  },
  {
    id: 'group_melodic_fx',
    name: 'Melodic Chords, Strings & FX',
    color: '#A855F7',
    padIds: [
      'rhodesC',
      'rhodesF',
      'rhodesG',
      'pluck',
      'brass',
      'nyatiti',
      'orutu',
      'kora',
      'sitar',
      'airhorn',
      'scratch',
      'vocalChop',
    ],
  },
];

interface PadAdsrsModalProps {
  isOpen: boolean;
  onClose: () => void;
  padAdsrs: Record<string, PadAdsrSettings>;
  onUpdatePadAdsr: (padId: DrumPadId, adsr: PadAdsrSettings) => void;
  padGroups: PadGroupConfig[];
  onUpdatePadGroupAdsr: (groupId: string, adsr: PadAdsrSettings) => void;
  onUpdatePadGroups?: (nextGroups: PadGroupConfig[]) => void;
  onNotify: (msg: string) => void;
}

const DEFAULT_ADSR: PadAdsrSettings = {
  attack: 0.008,
  decay: 0.15,
  sustain: 0.7,
  release: 0.25,
};

const PRESETS: Record<string, PadAdsrSettings> = {
  'Punchy Kick / Bass': { attack: 0.002, decay: 0.12, sustain: 0.4, release: 0.2 },
  'Smooth Pad / Chord': { attack: 0.120, decay: 0.40, sustain: 0.8, release: 0.8 },
  'Staccato Pluck': { attack: 0.005, decay: 0.08, sustain: 0.1, release: 0.1 },
  'Lush Ambient Wash': { attack: 0.300, decay: 0.60, sustain: 0.9, release: 1.5 },
};

export const PadAdsrsModal: React.FC<PadAdsrsModalProps> = ({
  isOpen,
  onClose,
  padAdsrs,
  onUpdatePadAdsr,
  padGroups,
  onUpdatePadGroupAdsr,
  onUpdatePadGroups,
  onNotify,
}) => {
  const [targetMode, setTargetMode] = useState<'single' | 'group'>('group');
  const [selectedPadId, setSelectedPadId] = useState<DrumPadId>('kick808');
  const [selectedGroupId, setSelectedGroupId] = useState<string>(
    padGroups[0]?.id || DEFAULT_PAD_GROUPS[0].id
  );
  const [editingGroupPads, setEditingGroupPads] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');

  if (!isOpen) return null;

  const activeGroup = padGroups.find((g) => g.id === selectedGroupId) || padGroups[0];
  const currentAdsr =
    targetMode === 'single'
      ? padAdsrs[selectedPadId] || DEFAULT_ADSR
      : activeGroup && activeGroup.padIds[0]
      ? padAdsrs[activeGroup.padIds[0]] || DEFAULT_ADSR
      : DEFAULT_ADSR;

  const handleChange = (key: keyof PadAdsrSettings, val: number) => {
    const next = { ...currentAdsr, [key]: val };
    if (targetMode === 'single') {
      onUpdatePadAdsr(selectedPadId, next);
    } else if (activeGroup) {
      onUpdatePadGroupAdsr(activeGroup.id, next);
    }
  };

  const applyPreset = (presetName: string) => {
    const preset = PRESETS[presetName];
    if (!preset) return;
    if (targetMode === 'single') {
      onUpdatePadAdsr(selectedPadId, preset);
      onNotify(`Applied "${presetName}" ADSR preset to pad ${selectedPadId}`);
    } else if (activeGroup) {
      onUpdatePadGroupAdsr(activeGroup.id, preset);
      onNotify(
        `Applied "${presetName}" ADSR preset to entire group "${activeGroup.name}" (${activeGroup.padIds.length} pads)`
      );
    }
  };

  const handleGroupColorChange = (groupId: string, color: string) => {
    if (!onUpdatePadGroups) return;
    onUpdatePadGroups(padGroups.map((g) => (g.id === groupId ? { ...g, color } : g)));
  };

  const handleTogglePadInActiveGroup = (padId: DrumPadId) => {
    if (!onUpdatePadGroups || !activeGroup) return;
    const isInActive = activeGroup.padIds.includes(padId);
    const updated = padGroups.map((g) => {
      if (g.id === activeGroup.id) {
        return {
          ...g,
          padIds: isInActive ? g.padIds.filter((id) => id !== padId) : [...g.padIds, padId],
        };
      }
      // Move pad cleanly out of other groups when assigning it to activeGroup
      if (!isInActive && g.padIds.includes(padId)) {
        return {
          ...g,
          padIds: g.padIds.filter((id) => id !== padId),
        };
      }
      return g;
    });
    onUpdatePadGroups(updated);
  };

  const handleCreateCustomGroup = () => {
    const cleaned = newGroupName.trim();
    if (!cleaned || !onUpdatePadGroups) return;
    const color = PAD_GROUP_COLORS[padGroups.length % PAD_GROUP_COLORS.length];
    const id = `group_${Date.now()}`;
    onUpdatePadGroups([...padGroups, { id, name: cleaned, color, padIds: [] }]);
    setSelectedGroupId(id);
    setNewGroupName('');
    setEditingGroupPads(true);
    onNotify(`Created pad group "${cleaned}". Select pads below to assign them.`);
  };

  const selectedPadConfig = DRUM_PADS.find((p: DrumPadConfig) => p.id === selectedPadId);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn">
      <div className="w-full max-w-2xl rounded-2xl bg-[#13161B] border border-amber-500/40 shadow-2xl shadow-amber-950/50 overflow-hidden flex flex-col">
        {/* Header */}
        <div className="p-5 border-b border-[#232833] flex items-center justify-between bg-gradient-to-r from-amber-500/15 via-[#13161B] to-[#13161B]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-slate-100 flex items-center gap-2">
                <span>Beat Pad Groups &amp; ADSR Envelope</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">
                  DSP Studio
                </span>
              </h3>
              <p className="text-xs text-slate-400">
                Categorize, color-code, and adjust ADSR envelopes for individual pads or entire Pad Groups simultaneously.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl text-slate-400 hover:text-slate-100 hover:bg-[#1B2028] flex items-center justify-center transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 overflow-y-auto max-h-[75vh]">
          {/* Target Mode Toggle */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0B0D10] border border-[#232833]">
            <button
              type="button"
              onClick={() => setTargetMode('group')}
              className={`min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                targetMode === 'group'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>Pad Groups (Simultaneous)</span>
            </button>
            <button
              type="button"
              onClick={() => setTargetMode('single')}
              className={`min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                targetMode === 'single'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Sliders className="w-4 h-4" />
              <span>Individual Pad</span>
            </button>
          </div>

          {targetMode === 'group' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <Palette className="w-4 h-4 text-amber-400" />
                  <span>Select Color-Coded Pad Group:</span>
                </label>
                {onUpdatePadGroups && activeGroup && (
                  <button
                    type="button"
                    onClick={() => setEditingGroupPads((v) => !v)}
                    className="px-2.5 py-1 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#2A313E] text-[11px] font-medium text-amber-300 transition-colors"
                  >
                    {editingGroupPads ? 'Hide Pad Assignments' : `Assign Pads to "${activeGroup.name}"`}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {padGroups.map((group) => {
                  const isSelected = group.id === (activeGroup?.id || selectedGroupId);
                  return (
                    <button
                      key={group.id}
                      type="button"
                      onClick={() => setSelectedGroupId(group.id)}
                      className={`p-3 rounded-xl border text-left flex flex-col justify-between gap-2 transition-all ${
                        isSelected
                          ? 'bg-[#1b2028] border-amber-500/60 shadow-lg'
                          : 'bg-[#0B0D10] border-[#232833] hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3.5 h-3.5 rounded-full shrink-0 shadow-sm"
                            style={{ backgroundColor: group.color }}
                          />
                          <span className="text-xs font-bold text-slate-100 truncate">{group.name}</span>
                        </div>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#13161B] border border-[#232833] text-amber-300 shrink-0">
                          {group.padIds.length} pads
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono truncate">
                        {group.padIds.length > 0 ? group.padIds.join(' · ') : 'No pads assigned yet'}
                      </div>
                    </button>
                  );
                })}
              </div>

              {onUpdatePadGroups && activeGroup && (
                <div className="p-3 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-slate-300">
                      <span>Group Color:</span>
                      <div className="flex items-center gap-1.5">
                        {PAD_GROUP_COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => handleGroupColorChange(activeGroup.id, hex)}
                            aria-label={`Set color ${hex}`}
                            className={`w-5 h-5 rounded-full border transition-transform ${
                              activeGroup.color === hex
                                ? 'border-white scale-110'
                                : 'border-transparent opacity-70 hover:opacity-100'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={newGroupName}
                        onChange={(e) => setNewGroupName(e.target.value)}
                        placeholder="New group name..."
                        maxLength={28}
                        className="px-2.5 py-1 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-100 focus:outline-none focus:border-amber-500 w-36"
                      />
                      <button
                        type="button"
                        onClick={handleCreateCustomGroup}
                        disabled={!newGroupName.trim()}
                        className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-xs font-semibold flex items-center gap-1 disabled:opacity-40"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Add Group</span>
                      </button>
                    </div>
                  </div>

                  {editingGroupPads && (
                    <div className="space-y-2 pt-2 border-t border-[#1D222B]">
                      <div className="text-[11px] text-slate-400">
                        Click pads to assign or remove them from{' '}
                        <strong className="text-slate-200">{activeGroup.name}</strong>:
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 max-h-40 overflow-y-auto pr-1">
                        {DRUM_PADS.map((pad) => {
                          const assignedHere = activeGroup.padIds.includes(pad.id);
                          const ownerGroup = padGroups.find((g) => g.padIds.includes(pad.id));
                          return (
                            <button
                              key={pad.id}
                              type="button"
                              onClick={() => handleTogglePadInActiveGroup(pad.id)}
                              className={`px-2 py-1.5 rounded-lg border text-left text-[11px] flex items-center justify-between gap-1 transition-colors ${
                                assignedHere
                                  ? 'bg-[#1B2028] text-slate-100'
                                  : 'bg-[#13161B] border-[#232833] text-slate-400 hover:text-slate-200'
                              }`}
                              style={
                                assignedHere
                                  ? { borderColor: activeGroup.color }
                                  : undefined
                              }
                            >
                              <span className="truncate flex items-center gap-1.5">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: ownerGroup?.color || '#475569' }}
                                />
                                <span className="truncate">{pad.label}</span>
                              </span>
                              {assignedHere && (
                                <Check className="w-3 h-3 shrink-0" style={{ color: activeGroup.color }} />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">Select Beat Pad to Shape:</label>
              <select
                value={selectedPadId}
                onChange={(e) => setSelectedPadId(e.target.value as DrumPadId)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0B0D10] border border-[#2A313E] text-slate-100 text-xs font-medium outline-none focus:border-amber-500"
              >
                <optgroup label="Core Studio Pads">
                  {DRUM_PADS.filter((p: DrumPadConfig) => p.originGroup === 'core').map((p: DrumPadConfig) => (
                    <option key={p.id} value={p.id}>
                      Pad [{p.keyBind}] {p.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Kenya & East Africa Pads">
                  {DRUM_PADS.filter((p: DrumPadConfig) => p.originGroup === 'kenya').map((p: DrumPadConfig) => (
                    <option key={p.id} value={p.id}>
                      Pad [{p.keyBind}] {p.label} ({p.regionHint})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Global World Instrument Pads">
                  {DRUM_PADS.filter((p: DrumPadConfig) => p.originGroup === 'global').map((p: DrumPadConfig) => (
                    <option key={p.id} value={p.id}>
                      Pad [{p.keyBind}] {p.label} ({p.regionHint})
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>
          )}

          {/* Quick Presets */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-300">Professional Sound Presets:</label>
            <div className="grid grid-cols-2 gap-2">
              {Object.keys(PRESETS).map((presetName) => (
                <button
                  key={presetName}
                  type="button"
                  onClick={() => applyPreset(presetName)}
                  className="min-h-[40px] px-3 py-2 rounded-xl bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-200 flex items-center justify-between transition-colors"
                >
                  <span className="truncate">{presetName}</span>
                  <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0 ml-2" />
                </button>
              ))}
            </div>
          </div>

          {/* ADSR Sliders Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-[#0B0D10] border border-[#232833]">
            {/* Attack */}
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs">
                <span className="font-semibold text-slate-200">Attack (A)</span>
                <span className="font-mono text-amber-400">{Math.round(currentAdsr.attack * 1000)}ms</span>
              </div>
              <input
                type="range"
                min="0.001"
                max="0.5"
                step="0.002"
                value={currentAdsr.attack}
                onChange={(e) => handleChange('attack', Number(e.target.value))}
                className="w-full accent-amber-500"
              />
              <p className="text-[10px] text-slate-500">Initial transient fade-in speed.</p>
            </div>

            {/* Decay */}
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs">
                <span className="font-semibold text-slate-200">Decay (D)</span>
                <span className="font-mono text-amber-400">{Math.round(currentAdsr.decay * 1000)}ms</span>
              </div>
              <input
                type="range"
                min="0.01"
                max="1.0"
                step="0.01"
                value={currentAdsr.decay}
                onChange={(e) => handleChange('decay', Number(e.target.value))}
                className="w-full accent-amber-500"
              />
              <p className="text-[10px] text-slate-500">Time from peak to sustain level.</p>
            </div>

            {/* Sustain */}
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs">
                <span className="font-semibold text-slate-200">Sustain (S)</span>
                <span className="font-mono text-amber-400">{Math.round(currentAdsr.sustain * 100)}%</span>
              </div>
              <input
                type="range"
                min="0.0"
                max="1.0"
                step="0.05"
                value={currentAdsr.sustain}
                onChange={(e) => handleChange('sustain', Number(e.target.value))}
                className="w-full accent-amber-500"
              />
              <p className="text-[10px] text-slate-500">Held volume level during sample playback.</p>
            </div>

            {/* Release */}
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs">
                <span className="font-semibold text-slate-200">Release (R)</span>
                <span className="font-mono text-amber-400">{Math.round(currentAdsr.release * 1000)}ms</span>
              </div>
              <input
                type="range"
                min="0.01"
                max="2.0"
                step="0.02"
                value={currentAdsr.release}
                onChange={(e) => handleChange('release', Number(e.target.value))}
                className="w-full accent-amber-500"
              />
              <p className="text-[10px] text-slate-500">Fade-out duration upon note release.</p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[#232833] bg-[#0B0D10] flex items-center justify-between text-xs text-slate-400">
          <span>
            {targetMode === 'group' ? (
              <>
                Active Group: <strong className="text-amber-300">{activeGroup?.name}</strong> (
                {activeGroup?.padIds.length || 0} pads updated simultaneously)
              </>
            ) : (
              <>
                Active Pad: <strong className="text-amber-300">{selectedPadConfig?.label || selectedPadId}</strong>
              </>
            )}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold transition-colors shadow-md shadow-amber-500/20"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
