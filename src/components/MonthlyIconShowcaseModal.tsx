import React, { useState } from 'react';
import {
  ALL_MONTH_EDITIONS,
  getMonthlyEdition,
  type MonthlyEditionData,
  MONTH_NAMES,
} from '../services/endOfMonthUpdate';
import { MonthlyBrandIcon } from './MonthlyBrandIcon';
import { X, Calendar, Sparkles, Check, RefreshCw } from 'lucide-react';

interface MonthlyIconShowcaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  activePreviewMonth?: number;
  onSelectPreviewMonth: (monthIdx: number | undefined) => void;
}

export const MonthlyIconShowcaseModal: React.FC<MonthlyIconShowcaseModalProps> = ({
  isOpen,
  onClose,
  activePreviewMonth,
  onSelectPreviewMonth,
}) => {
  const currentActualMonth = new Date().getMonth();
  const [selectedMonth, setSelectedMonth] = useState<number>(
    activePreviewMonth !== undefined ? activePreviewMonth : currentActualMonth
  );

  if (!isOpen) return null;

  const currentEdition: MonthlyEditionData = getMonthlyEdition(selectedMonth);
  const isActualMonth = selectedMonth === currentActualMonth;
  const isCurrentActivePreview =
    activePreviewMonth === selectedMonth || (activePreviewMonth === undefined && isActualMonth);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-md animate-fadeIn"
      role="dialog"
      aria-modal="true"
      aria-labelledby="monthly-icon-title"
    >
      <div className="relative w-full max-w-2xl bg-[#0F1216] border border-[#232833] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#232833] flex items-center justify-between gap-4 bg-[#14171E]/80">
          <div className="flex items-center gap-3">
            <div
              className="w-3 h-3 rounded-full"
              style={{ backgroundColor: currentEdition.accentColor }}
            />
            <div>
              <h2 id="monthly-icon-title" className="text-base sm:text-lg font-bold text-slate-100 flex items-center gap-2">
                <span>SoundDeck Original Mascot · Monthly Look System</span>
                <span className="text-xs px-2 py-0.5 rounded font-mono bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                  Preserved Mascot
                </span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Your original Sonic Phoenix mascot preserved and automatically styled with a cool new theme every month
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close monthly icon modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#1C2028] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body content */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-6">
          {/* Main Hero Icon Showcase for Selected Month */}
          <div
            className="relative p-6 rounded-2xl border flex flex-col sm:flex-row items-center gap-6 overflow-hidden bg-gradient-to-br"
            style={{
              borderColor: `${currentEdition.accentColor}55`,
              background: `linear-gradient(135deg, ${currentEdition.accentColor}15 0%, #13161B 65%, #0B0D10 100%)`,
            }}
          >
            {/* Ambient glow behind main icon */}
            <div
              className="absolute -top-16 -left-16 w-48 h-48 rounded-full blur-3xl opacity-35 pointer-events-none"
              style={{ backgroundColor: currentEdition.accentColor }}
            />

            {/* Giant Icon Display */}
            <div className="relative shrink-0 flex flex-col items-center">
              <MonthlyBrandIcon
                size="2xl"
                monthIndex={selectedMonth}
                interactive={false}
                className="shadow-2xl"
              />
              <div
                className="mt-3 px-3 py-1 rounded-full text-xs font-mono font-bold tracking-wider border shadow-sm"
                style={{
                  backgroundColor: `${currentEdition.accentColor}25`,
                  color: currentEdition.accentColor,
                  borderColor: `${currentEdition.accentColor}50`,
                }}
              >
                {currentEdition.badgeLabel}
              </div>
            </div>

            {/* Description & Theme details */}
            <div className="flex-1 min-w-0 text-center sm:text-left space-y-2">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <span className="text-xs font-mono text-slate-400 uppercase tracking-wider">
                  Month {selectedMonth + 1} of 12 · {currentEdition.monthName}
                </span>
                {isActualMonth && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                    Live Current Month
                  </span>
                )}
              </div>

              <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                {currentEdition.editionName}
              </h3>

              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                {currentEdition.description}
              </p>

              <div className="pt-2 flex flex-wrap items-center justify-center sm:justify-start gap-3 text-xs">
                <div className="flex items-center gap-1.5 text-slate-300 bg-[#171B22] px-2.5 py-1 rounded-lg border border-[#232833]">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: currentEdition.accentColor }} />
                  <span className="font-mono text-slate-200">{currentEdition.accentColor}</span>
                </div>
                <div className="flex items-center gap-1.5 text-slate-300 bg-[#171B22] px-2.5 py-1 rounded-lg border border-[#232833]">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span className="capitalize">{currentEdition.iconTheme} Aesthetic</span>
                </div>
              </div>
            </div>
          </div>

          {/* 12-Month Interactive Strip */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-amber-400" />
                <span>Select Any Month to Preview Its Look</span>
              </span>
              <span className="text-[11px] text-slate-400">
                Click a month to inspect
              </span>
            </div>

            <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
              {MONTH_NAMES.map((name, idx) => {
                const item = ALL_MONTH_EDITIONS[idx];
                const isSelected = selectedMonth === idx;
                const isNow = currentActualMonth === idx;
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setSelectedMonth(idx)}
                    className={`relative p-2 rounded-xl border text-left transition-all flex flex-col items-center gap-1.5 ${
                      isSelected
                        ? 'bg-[#1A1F29] border-cyan-400 shadow-md ring-1 ring-cyan-400/40'
                        : 'bg-[#12151B] hover:bg-[#181D25] border-[#232833] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {isNow && (
                      <span className="absolute -top-1.5 -right-1 text-[9px] font-bold px-1 rounded bg-emerald-500 text-slate-950">
                        NOW
                      </span>
                    )}
                    <MonthlyBrandIcon size="xs" monthIndex={idx} interactive={false} />
                    <span className="text-[11px] font-semibold text-slate-200 whitespace-nowrap">
                      {item.shortCode}
                    </span>
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: item.accentColor }}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Automatic Calendar Guarantee Notice */}
          <div className="p-3.5 rounded-xl bg-[#141820] border border-[#232833] flex items-start gap-3 text-xs text-slate-300">
            <RefreshCw className="w-4 h-4 text-cyan-400 mt-0.5 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold text-slate-200">
                Guaranteed Automatic Monthly Mascot Evolution
              </p>
              <p className="text-slate-400 leading-normal">
                Your original Sonic Phoenix mascot is permanently retained. On the 1st of every month at 00:00:00, SoundDeck Studio automatically reads <code className="text-cyan-300">new Date().getMonth()</code> to refresh its surrounding aura, holographic equalizer pulses, theme glow, and edition badge.
              </p>
            </div>
          </div>
        </div>

        {/* Footer actions */}
        <div className="px-5 py-3.5 border-t border-[#232833] bg-[#14171E]/80 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-400 flex items-center gap-2">
            <span>Viewing:</span>
            <strong className="text-slate-200">{currentEdition.monthName} ({currentEdition.badgeLabel})</strong>
          </div>

          <div className="flex items-center gap-2">
            {activePreviewMonth !== undefined && (
              <button
                type="button"
                onClick={() => {
                  onSelectPreviewMonth(undefined);
                  setSelectedMonth(currentActualMonth);
                }}
                className="px-3 py-1.5 rounded-lg border border-[#2E3646] hover:bg-[#1E232E] text-xs font-medium text-slate-300 transition-colors"
              >
                Reset to Live Month
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onSelectPreviewMonth(selectedMonth === currentActualMonth ? undefined : selectedMonth);
                onClose();
              }}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                isCurrentActivePreview
                  ? 'bg-slate-700 text-slate-200 cursor-default'
                  : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold'
              }`}
            >
              {isCurrentActivePreview ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Currently Applied</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Apply {currentEdition.shortCode} Look</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
