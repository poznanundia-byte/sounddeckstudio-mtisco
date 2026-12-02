import React, { useState } from 'react';
import { getMonthlyEdition, type MonthlyEditionData } from '../services/endOfMonthUpdate';

export interface MonthlyBrandIconProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  monthIndex?: number;
  showBadge?: boolean;
  className?: string;
  onClick?: () => void;
  interactive?: boolean;
}

const SIZE_MAP = {
  xs: { container: 'w-6 h-6', img: 'w-6 h-6 rounded-md', badge: 'text-[9px] px-1 py-0', star: 'w-1.5 h-1.5' },
  sm: { container: 'w-8 h-8', img: 'w-8 h-8 rounded-lg', badge: 'text-[10px] px-1.5 py-0.5', star: 'w-2 h-2' },
  md: { container: 'w-10 h-10', img: 'w-10 h-10 rounded-xl', badge: 'text-xs px-2 py-0.5', star: 'w-2.5 h-2.5' },
  lg: { container: 'w-14 h-14', img: 'w-14 h-14 rounded-2xl', badge: 'text-xs px-2.5 py-1', star: 'w-3.5 h-3.5' },
  xl: { container: 'w-24 h-24', img: 'w-24 h-24 rounded-3xl', badge: 'text-sm px-3 py-1', star: 'w-5 h-5' },
  '2xl': { container: 'w-44 h-44', img: 'w-44 h-44 rounded-3xl', badge: 'text-sm px-3.5 py-1', star: 'w-8 h-8' },
};

export const MonthlyBrandIcon: React.FC<MonthlyBrandIconProps> = ({
  size = 'sm',
  monthIndex,
  showBadge = false,
  className = '',
  onClick,
  interactive = false,
}) => {
  const [imgError, setImgError] = useState(false);
  const edition: MonthlyEditionData = getMonthlyEdition(monthIndex);
  const dimensions = SIZE_MAP[size] || SIZE_MAP.sm;

  const isClickable = interactive || Boolean(onClick);

  return (
    <div
      className={`relative inline-flex items-center shrink-0 select-none ${
        isClickable ? 'cursor-pointer group' : ''
      } ${className}`}
      onClick={onClick}
      role={isClickable ? 'button' : undefined}
      tabIndex={isClickable ? 0 : undefined}
      onKeyDown={(e) => {
        if (isClickable && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onClick?.();
        }
      }}
      aria-label={`SoundDeck Original Sonic Bird Logo · ${edition.monthName} New Look`}
      title={`SoundDeck Studio Original Mascot · ${edition.editionName} (Click to inspect monthly look)`}
    >
      {/* Outer Soundwave Aura Wrapper */}
      <div
        className={`relative ${dimensions.container} rounded-[inherit] transition-all duration-300 ${
          isClickable ? 'group-hover:scale-105 group-active:scale-95' : ''
        }`}
      >
        {/* Ambient Chromatic Glow in Monthly Theme Color */}
        <div
          className="absolute -inset-1 rounded-[inherit] opacity-60 blur-md pointer-events-none transition-opacity duration-300 group-hover:opacity-100"
          style={{ background: edition.accentColor }}
        />

        {/* Concentric Audio Equalizer Pulse Ring */}
        <div
          className="absolute -inset-0.5 rounded-[inherit] pointer-events-none border border-dashed opacity-50 transition-all duration-500 group-hover:opacity-90 group-hover:scale-105"
          style={{
            borderColor: edition.accentColor,
            boxShadow: `0 0 12px ${edition.glowColor}`,
          }}
        />

        {/* Main Logo Card Housing the Original Phoenix Logo */}
        <div
          className="relative w-full h-full rounded-[inherit] p-[1.5px] bg-[#0E1117] border shadow-2xl overflow-hidden flex items-center justify-center transition-colors duration-300"
          style={{ borderColor: `${edition.accentColor}80` }}
        >
          {/* Subtle Monthly Theme Gradient Tint */}
          <div
            className={`absolute inset-0 bg-gradient-to-tr ${edition.gradient} opacity-30 pointer-events-none mix-blend-screen`}
          />

          {/* Authentic Original Sonic Bird Mascot Image */}
          {!imgError ? (
            <img
              src="/app-logo.png"
              alt="SoundDeck Original Sonic Bird Logo"
              onError={() => setImgError(true)}
              className={`${dimensions.img} object-contain w-full h-full block relative z-10 transition-transform duration-300 group-hover:scale-105`}
              referrerPolicy="no-referrer"
            />
          ) : (
            /* Styled procedural SVG fallback maintaining original sonic phoenix identity */
            <div className="relative z-10 w-full h-full flex items-center justify-center bg-[#0B0D10]">
              <svg
                viewBox="0 0 100 100"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="w-4/5 h-4/5"
              >
                {/* Sonic Phoenix Silhouette */}
                <path
                  d="M15 65 Q30 50 45 45 Q55 25 70 30 Q60 40 50 55 Q35 75 15 85 Z"
                  fill="#1C212B"
                  stroke={edition.accentColor}
                  strokeWidth="2.5"
                />
                {/* Equalizer Wings */}
                <rect x="35" y="38" width="4" height="18" rx="2" fill={edition.accentColor} />
                <rect x="42" y="32" width="4" height="24" rx="2" fill="#A855F7" />
                <rect x="49" y="36" width="4" height="20" rx="2" fill={edition.accentColor} />
                {/* Beak with Music Note */}
                <circle cx="74" cy="30" r="4" fill="#FFFFFF" />
              </svg>
            </div>
          )}

          {/* Cool Animated Star Burst on the Note Sparkle (Upper Right) */}
          <div
            className={`absolute top-[16%] right-[18%] ${dimensions.star} pointer-events-none z-20 flex items-center justify-center`}
            aria-hidden="true"
          >
            <span
              className="absolute inset-0 rounded-full animate-ping opacity-75"
              style={{ backgroundColor: edition.accentColor }}
            />
            <span
              className="relative w-full h-full rounded-full shadow-sm"
              style={{
                backgroundColor: '#FFFFFF',
                boxShadow: `0 0 8px ${edition.accentColor}, 0 0 14px #FFFFFF`,
              }}
            />
          </div>

          {/* Shimmer Light Sweep across the Original Bird on Hover */}
          <div className="absolute inset-0 pointer-events-none bg-gradient-to-r from-transparent via-white/20 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-700 ease-out z-20" />
        </div>

        {/* Month Jewel Dot on Bottom Right */}
        <div
          className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-slate-950 shadow-md z-30 ring-1"
          style={{
            backgroundColor: edition.accentColor,
            boxShadow: `0 0 6px ${edition.accentColor}`,
          }}
          title={`${edition.monthName} Active Edition Look`}
        />
      </div>

      {showBadge && (
        <span
          className={`ml-2.5 font-mono font-bold tracking-wider rounded-md border whitespace-nowrap shrink-0 transition-transform duration-200 group-hover:scale-105 ${dimensions.badge} ${edition.badgeBg}`}
        >
          {edition.badgeLabel}
        </span>
      )}
    </div>
  );
};
