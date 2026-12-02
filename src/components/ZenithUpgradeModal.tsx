import React from 'react';
import { Sparkles, CheckCircle2, Disc3, ShieldCheck, Zap } from 'lucide-react';
import { ZENITH_EDITION_NAME, ZENITH_VERSION_STRING, type ZenithUpgradeNotice } from '../services/endOfMonthUpdate';
import { MonthlyBrandIcon } from './MonthlyBrandIcon';

interface ZenithUpgradeModalProps {
  notice: ZenithUpgradeNotice;
  onDismiss: () => void;
}

export const ZenithUpgradeModal: React.FC<ZenithUpgradeModalProps> = ({ notice, onDismiss }) => {
  return (
    <div
      className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="End of Month Zenith Upgrade Notification"
    >
      <div className="relative w-full max-w-lg rounded-3xl bg-[#11141B] border border-amber-500/60 p-6 sm:p-8 space-y-6 shadow-[0_0_50px_rgba(245,158,11,0.35)] overflow-hidden">
        {/* Glow backdrop */}
        <div className="absolute -right-16 -top-16 w-48 h-48 bg-amber-500/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -left-16 -bottom-16 w-48 h-48 bg-purple-500/15 rounded-full blur-3xl pointer-events-none" />

        <div className="flex items-start gap-4 relative z-10">
          <div className="shrink-0">
            <MonthlyBrandIcon size="lg" interactive={false} />
          </div>
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-[10px] font-mono font-bold text-amber-300 uppercase tracking-wider">
                End-of-Month Auto-Upgrade
              </span>
              <span className="text-[10px] font-mono text-emerald-400 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Installed App Verified</span>
              </span>
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-slate-100 tracking-tight">
              {ZENITH_EDITION_NAME} ({ZENITH_VERSION_STRING})
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Because you have downloaded and installed SoundDeck Studio as your dedicated offline app, our end-of-month upgrade engine has automatically updated your studio to the next generation!
            </p>
          </div>
        </div>

        {/* Feature Upgrades Checklist */}
        <div className="space-y-3 relative z-10">
          <div className="text-xs font-semibold text-amber-400 flex items-center gap-1.5">
            <Zap className="w-4 h-4 text-amber-400" />
            <span>New Zenith System Upgrades &amp; Features:</span>
          </div>
          <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
            {notice.features.map((feat, idx) => (
              <div
                key={idx}
                className="p-3 rounded-xl bg-[#0B0D10] border border-[#232833] flex items-start gap-3 text-xs text-slate-200"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{feat}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="pt-2 relative z-10 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onDismiss}
            className="w-full min-h-[44px] px-6 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-slate-950 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all shadow-lg shadow-amber-500/25"
          >
            <Disc3 className="w-4 h-4" />
            <span>Launch Zenith Studio Edition</span>
          </button>
        </div>
      </div>
    </div>
  );
};
