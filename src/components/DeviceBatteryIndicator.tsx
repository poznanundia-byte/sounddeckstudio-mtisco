import React, { useEffect, useState } from 'react';
import { Battery, BatteryCharging, BatteryFull, BatteryLow, BatteryMedium, Zap } from 'lucide-react';

interface BatteryManagerEventTarget extends EventTarget {
  level: number;
  charging: boolean;
  chargingTime: number;
  dischargingTime: number;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
}

interface NavigatorWithBattery extends Navigator {
  getBattery?: () => Promise<BatteryManagerEventTarget>;
}

export const DeviceBatteryIndicator: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [level, setLevel] = useState<number>(0.85); // default mock/fallback 85%
  const [charging, setCharging] = useState<boolean>(true);
  const [supported, setSupported] = useState<boolean>(false);

  useEffect(() => {
    let batteryObj: BatteryManagerEventTarget | null = null;
    let isMounted = true;

    const nav = navigator as NavigatorWithBattery;
    if (nav && typeof nav.getBattery === 'function') {
      nav
        .getBattery()
        .then((bat) => {
          if (!isMounted) return;
          batteryObj = bat;
          setSupported(true);
          setLevel(bat.level);
          setCharging(bat.charging);

          const handleLevelChange = () => {
            if (isMounted && batteryObj) {
              setLevel(batteryObj.level);
            }
          };
          const handleChargingChange = () => {
            if (isMounted && batteryObj) {
              setCharging(batteryObj.charging);
            }
          };

          bat.addEventListener('levelchange', handleLevelChange);
          bat.addEventListener('chargingchange', handleChargingChange);
        })
        .catch(() => {
          // Fall back gracefully if Battery API is restricted or denied
          if (isMounted) {
            setSupported(false);
          }
        });
    }

    return () => {
      isMounted = false;
      if (batteryObj) {
        // cleanup listeners if needed
      }
    };
  }, []);

  const percentage = Math.round(level * 100);

  const BatteryIcon =
    charging
      ? BatteryCharging
      : percentage > 85
      ? BatteryFull
      : percentage > 35
      ? BatteryMedium
      : percentage > 15
      ? BatteryLow
      : Battery;

  const colorClass =
    charging
      ? 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30'
      : percentage <= 20
      ? 'text-rose-400 bg-rose-500/15 border-rose-500/35 animate-pulse'
      : percentage <= 40
      ? 'text-amber-400 bg-amber-500/15 border-amber-500/30'
      : 'text-slate-300 bg-[#13161B] border-[#232833]';

  return (
    <div
      title={
        supported
          ? `Device Battery: ${percentage}%${charging ? ' (Charging)' : ''} - Optimal for long studio sessions`
          : `Device Power: ${percentage}% (Estimated Studio Level)`
      }
      className={`min-h-[40px] px-2.5 rounded-xl border text-xs font-mono font-medium flex items-center gap-1.5 transition-colors select-none ${colorClass} ${className}`}
    >
      <BatteryIcon className="w-3.5 h-3.5 shrink-0" />
      <span className="tabular-nums font-semibold">{percentage}%</span>
      {charging && <Zap className="w-3 h-3 text-emerald-400 fill-emerald-400/30 shrink-0" />}
    </div>
  );
};
