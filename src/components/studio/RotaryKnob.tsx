import React, { useRef } from 'react';

interface RotaryKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  size?: number;
  accentColor?: string;
  unit?: string;
  formatValue?: (val: number) => string;
  disabled?: boolean;
  onChange: (next: number) => void;
}

export function RotaryKnob({
  label,
  value,
  min,
  max,
  step = 0.1,
  defaultValue,
  size = 42,
  accentColor = '#F59E0B',
  unit = '',
  formatValue,
  disabled = false,
  onChange,
}: RotaryKnobProps) {
  const dragRef = useRef<{ startY: number; startVal: number } | null>(null);

  const clamped = Math.max(min, Math.min(max, value));
  const norm = max > min ? (clamped - min) / (max - min) : 0;
  // Sweep from -135deg to +135deg (270 degrees total)
  const startAngleDeg = -135;
  const endAngleDeg = 135;
  const currentAngleDeg = startAngleDeg + norm * (endAngleDeg - startAngleDeg);

  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.37;

  const polarToXY = (deg: number, r: number) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return {
      x: cx + r * Math.cos(rad),
      y: cy + r * Math.sin(rad),
    };
  };

  const describeArc = (fromDeg: number, toDeg: number, r: number) => {
    const start = polarToXY(toDeg, r);
    const end = polarToXY(fromDeg, r);
    const largeArc = Math.abs(toDeg - fromDeg) <= 180 ? '0' : '1';
    return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  };

  const snapStep = (raw: number) => {
    const clampedVal = Math.max(min, Math.min(max, raw));
    const stepped = Math.round(clampedVal / step) * step;
    const decimals = step < 1 ? Math.min(3, String(step).split('.')[1]?.length || 1) : 0;
    return Number(stepped.toFixed(decimals));
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = { startY: e.clientY, startVal: clamped };
    const sensitivity = (max - min) / 130;

    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current) return;
      const dy = dragRef.current.startY - ev.clientY;
      const next = snapStep(dragRef.current.startVal + dy * sensitivity);
      onChange(next);
    };

    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleDoubleClick = () => {
    if (disabled) return;
    if (typeof defaultValue === 'number') {
      onChange(defaultValue);
    }
  };

  const pointerTip = polarToXY(currentAngleDeg, radius - 3);
  const pointerBase = polarToXY(currentAngleDeg, radius * 0.25);

  const displayStr = formatValue
    ? formatValue(clamped)
    : `${step >= 1 ? Math.round(clamped) : clamped.toFixed(1)}${unit}`;

  return (
    <div
      className={`flex flex-col items-center select-none ${
        disabled ? 'opacity-45 pointer-events-none' : 'cursor-ns-resize'
      }`}
      onPointerDown={handlePointerDown}
      onDoubleClick={handleDoubleClick}
      title={`${label}: ${displayStr} (Drag vertically, double-click to reset)`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="overflow-visible">
        {/* Background track arc */}
        <path
          d={describeArc(startAngleDeg, endAngleDeg, radius)}
          fill="none"
          stroke="#1E2430"
          strokeWidth={3}
          strokeLinecap="round"
        />
        {/* Active value arc */}
        {norm > 0.005 && (
          <path
            d={describeArc(startAngleDeg, currentAngleDeg, radius)}
            fill="none"
            stroke={accentColor}
            strokeWidth={3}
            strokeLinecap="round"
          />
        )}
        {/* Metallic dial cap */}
        <circle
          cx={cx}
          cy={cy}
          r={radius - 4.5}
          fill="#171B22"
          stroke="#2E3545"
          strokeWidth={1.2}
        />
        {/* Indicator tick */}
        <line
          x1={pointerBase.x}
          y1={pointerBase.y}
          x2={pointerTip.x}
          y2={pointerTip.y}
          stroke={accentColor}
          strokeWidth={2}
          strokeLinecap="round"
        />
      </svg>
      <span className="text-[10px] font-medium text-slate-300 leading-tight mt-0.5 truncate max-w-[64px]">
        {label}
      </span>
      <span className="text-[9px] font-mono text-slate-400 tabular-nums leading-tight">
        {displayStr}
      </span>
    </div>
  );
}
