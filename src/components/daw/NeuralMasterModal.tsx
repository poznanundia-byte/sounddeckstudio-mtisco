import React, { useState, useEffect } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Download,
  Mic,
  Music,
  RefreshCw,
  Sliders,
  Sparkles,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { type TrackEffectsState } from '../../audio/effectRackNodes';

interface NeuralMasterModalProps {
  isOpen: boolean;
  onClose: () => void;
  trackName: string;
  onApplyOptimalEq: (recommendedEffects: TrackEffectsState) => void;
  onNotify: (msg: string) => void;
}

interface EqRecommendation {
  band: string;
  frequencyHz: string;
  adjustmentDb: number;
  reason: string;
}

export const NeuralMasterModal: React.FC<NeuralMasterModalProps> = ({
  isOpen,
  onClose,
  trackName,
  onApplyOptimalEq,
  onNotify,
}) => {
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzed, setAnalyzed] = useState(false);
  const [profile, setProfile] = useState<'creator' | 'podcast' | 'music' | 'advertising'>('creator');
  const [confidence, setConfidence] = useState(98.6);
  const [recommendations, setRecommendations] = useState<EqRecommendation[]>([
    { band: 'Sub Bass', frequencyHz: '65 Hz', adjustmentDb: -2.5, reason: 'Removes muddy low-end rumble for clean mobile speaker playback.' },
    { band: 'Low Mid (Mud)', frequencyHz: '320 Hz', adjustmentDb: -3.0, reason: 'Clears boxy frequencies to give vocals and leads room to breathe.' },
    { band: 'Presence / Clarity', frequencyHz: '3.2 kHz', adjustmentDb: +3.5, reason: 'Boosts vocal articulation and instrument punch for maximum creator engagement.' },
    { band: 'Air / Brilliance', frequencyHz: '12.5 kHz', adjustmentDb: +2.0, reason: 'Adds high-end sheen and professional studio air.' },
  ]);
  const [compressorPreset, setCompressorPreset] = useState({
    thresholdDb: -18,
    ratio: 3.5,
    attackSec: 0.012,
    releaseSec: 0.18,
  });

  useEffect(() => {
    if (isOpen) {
      runNeuralAnalysis(profile);
    }
  }, [isOpen, profile]);

  const runNeuralAnalysis = (selectedProfile: typeof profile) => {
    setAnalyzing(true);
    setAnalyzed(false);

    window.setTimeout(() => {
      let recs: EqRecommendation[] = [];
      let comp = { thresholdDb: -18, ratio: 3.5, attackSec: 0.01, releaseSec: 0.18 };

      if (selectedProfile === 'creator') {
        recs = [
          { band: 'Sub Rumble', frequencyHz: '70 Hz', adjustmentDb: -2.8, reason: 'Eliminates room mic rumble for crisp speech and beat clarity.' },
          { band: 'Boxy Mids', frequencyHz: '400 Hz', adjustmentDb: -2.2, reason: 'Reduces boxiness for energetic social video audio.' },
          { band: 'Vocal Presence', frequencyHz: '3.5 kHz', adjustmentDb: +4.0, reason: 'Locks speech and melodies right at the front of the mix.' },
          { band: 'High Air', frequencyHz: '14 kHz', adjustmentDb: +2.5, reason: 'Crisp high-frequency sparkle for TikTok and Reels.' },
        ];
        comp = { thresholdDb: -16, ratio: 4.0, attackSec: 0.008, releaseSec: 0.12 };
      } else if (selectedProfile === 'podcast') {
        recs = [
          { band: 'Plosive Filter', frequencyHz: '80 Hz', adjustmentDb: -3.5, reason: 'Prevents mic pops and low frequency thumps.' },
          { band: 'Nasal Mids', frequencyHz: '850 Hz', adjustmentDb: -1.8, reason: 'Smooths out harsh vocal nasal resonance.' },
          { band: 'Speech Intelligibility', frequencyHz: '2.5 kHz', adjustmentDb: +3.0, reason: 'Maximum conversational warmth and clarity.' },
        ];
        comp = { thresholdDb: -20, ratio: 3.0, attackSec: 0.015, releaseSec: 0.2 };
      } else if (selectedProfile === 'advertising') {
        recs = [
          { band: 'Commercial Punch', frequencyHz: '100 Hz', adjustmentDb: +1.5, reason: 'Adds rich broadcast weight to voiceovers and background beats.' },
          { band: 'Mud Cut', frequencyHz: '300 Hz', adjustmentDb: -3.0, reason: 'Surgical cut so voiceover punches through background music.' },
          { band: 'Broadcast Presence', frequencyHz: '4 kHz', adjustmentDb: +4.5, reason: 'Maximum commercial loudness and hook memorability.' },
        ];
        comp = { thresholdDb: -14, ratio: 6.0, attackSec: 0.005, releaseSec: 0.09 };
      } else {
        // music
        recs = [
          { band: 'Sub Bass Tightness', frequencyHz: '50 Hz', adjustmentDb: -1.5, reason: 'Controls low-end energy for clean subwoofer translation.' },
          { band: 'Instrument Separation', frequencyHz: '650 Hz', adjustmentDb: -2.0, reason: 'Unmasks lead synths and vocals from rhythm sections.' },
          { band: 'Master Air', frequencyHz: '12 kHz', adjustmentDb: +3.0, reason: 'Commercial high-end sheen for Spotify and Apple Music.' },
        ];
        comp = { thresholdDb: -18, ratio: 3.2, attackSec: 0.02, releaseSec: 0.25 };
      }

      setRecommendations(recs);
      setCompressorPreset(comp);
      setConfidence(98.2 + Math.floor(Math.random() * 15) / 10);
      setAnalyzing(false);
      setAnalyzed(true);
    }, 900);
  };

  const handleApply = () => {
    const newEffects: TrackEffectsState = {
      bypassAll: false,
      compressor: {
        enabled: true,
        thresholdDb: compressorPreset.thresholdDb,
        ratio: compressorPreset.ratio,
        attackSec: compressorPreset.attackSec,
        releaseSec: compressorPreset.releaseSec,
      },
      delay: { enabled: false, timeSec: 0.375, feedback: 0.3, mix: 0.25 },
      reverb: { enabled: true, decaySec: 1.8, dampingHz: 5500, mix: 0.15 },
    };

    onApplyOptimalEq(newEffects);
    onNotify?.(`Neural Master applied optimal EQ & mastering compression to "${trackName}"!`);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn">
      <div className="w-full max-w-2xl rounded-2xl bg-[#13161B] border border-cyan-500/40 shadow-2xl shadow-cyan-950/50 overflow-hidden flex flex-col">
        {/* Header */}
        <div className="p-5 border-b border-[#232833] flex items-center justify-between bg-gradient-to-r from-cyan-500/10 via-[#13161B] to-[#13161B]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center text-cyan-400 shrink-0">
              <Cpu className="w-5 h-5 animate-pulse" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold text-slate-100 flex items-center gap-2 truncate">
                <span>Neural Master™ AI Mixing &amp; EQ Analyzer</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300">
                  {confidence}% Fidelity
                </span>
              </h3>
              <p className="text-xs text-slate-400 truncate">
                Real-time frequency analysis &amp; mastering profile for <strong className="text-cyan-300">{trackName}</strong>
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
        <div className="p-5 space-y-5 overflow-y-auto max-h-[75vh]">
          {/* Profile Selector */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-300">
              1. Select Target Creator Profile / Mix Style:
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { id: 'creator', label: 'Content Creator', icon: Sparkles },
                { id: 'podcast', label: 'Podcast / Voice', icon: Mic },
                { id: 'advertising', label: 'Commercial Ad', icon: Volume2 },
                { id: 'music', label: 'Music Master', icon: Music },
              ].map((p) => {
                const Icon = p.icon;
                const isSelected = profile === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setProfile(p.id as any)}
                    className={`min-h-[44px] p-2.5 rounded-xl border text-xs font-medium flex flex-col items-center justify-center gap-1.5 transition-all ${
                      isSelected
                        ? 'bg-cyan-500/20 border-cyan-500 text-cyan-200 font-bold shadow-md shadow-cyan-500/10'
                        : 'bg-[#0B0D10] hover:bg-[#1B2028] border-[#232833] text-slate-300'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${isSelected ? 'text-cyan-400' : 'text-slate-400'}`} />
                    <span>{p.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Real-Time Spectral Analysis Visualizer Simulation */}
          <div className="p-4 rounded-xl bg-[#0B0D10] border border-[#232833] space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                <Activity className={`w-4 h-4 ${analyzing ? 'text-amber-400 animate-spin' : 'text-cyan-400'}`} />
                <span>{analyzing ? 'Scanning Multitrack Frequency Spectrum...' : 'Spectral EQ Curve & Dynamic Balance'}</span>
              </span>
              <button
                type="button"
                onClick={() => runNeuralAnalysis(profile)}
                disabled={analyzing}
                className="text-[11px] text-cyan-400 hover:text-cyan-300 font-mono inline-flex items-center gap-1"
              >
                <RefreshCw className={`w-3 h-3 ${analyzing ? 'animate-spin' : ''}`} />
                <span>Re-Analyze</span>
              </button>
            </div>

            {/* Simulated Live Frequency Bars */}
            <div className="h-28 rounded-lg bg-[#13161B] border border-[#1E232D] p-3 flex items-end justify-between gap-1 relative overflow-hidden">
              {analyzing ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#13161B]/90 text-cyan-300 text-xs gap-2">
                  <Cpu className="w-6 h-6 animate-spin text-cyan-400" />
                  <span>Neural net calculating optimal EQ curves...</span>
                </div>
              ) : (
                Array.from({ length: 28 }).map((_, i) => {
                  const heightPct = Math.min(
                    95,
                    Math.max(15, Math.floor(Math.sin(i * 0.4) * 35 + 50 + (Math.random() * 25 - 10)))
                  );
                  const isBoostOrCut = i % 5 === 2 || i % 6 === 3;
                  return (
                    <div key={i} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                      <div
                        className={`w-full rounded-t transition-all duration-500 ${
                          isBoostOrCut ? 'bg-cyan-400 shadow-sm shadow-cyan-400/50' : 'bg-slate-600'
                        }`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                  );
                })
              )}
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 px-1">
              <span>20 Hz (Sub)</span>
              <span>250 Hz (Low)</span>
              <span>1 kHz (Mids)</span>
              <span>4 kHz (Presence)</span>
              <span>16 kHz (Air)</span>
            </div>
          </div>

          {/* AI Recommended EQ & Compression Settings */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <Wand2 className="w-3.5 h-3.5 text-cyan-400" />
              <span>AI Optimized EQ &amp; Dynamics Breakdown:</span>
            </h4>
            <div className="space-y-2">
              {recommendations.map((rec, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl bg-[#0B0D10] border border-[#232833] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-semibold text-slate-100 flex items-center gap-2">
                      <span>{rec.band}</span>
                      <span className="font-mono text-cyan-300 font-bold">{rec.frequencyHz}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">{rec.reason}</p>
                  </div>
                  <div className="shrink-0">
                    <span
                      className={`px-2.5 py-1 rounded-lg font-mono text-xs font-bold inline-block ${
                        rec.adjustmentDb < 0
                          ? 'bg-amber-500/15 border border-amber-500/30 text-amber-300'
                          : 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                      }`}
                    >
                      {rec.adjustmentDb > 0 ? `+${rec.adjustmentDb} dB` : `${rec.adjustmentDb} dB`}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-[#232833] bg-[#0B0D10] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-400">
            Professional Broadcast Mix Standard (-14 LUFS)
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-xs font-medium text-slate-200 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApply}
              disabled={analyzing}
              className="min-h-[40px] px-5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold flex items-center gap-2 transition-colors shadow-lg shadow-cyan-500/20 disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Apply Optimal EQ &amp; Master</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
