import { useRef } from 'react';

interface VdjRotaryKnobProps {
  label: string;
  value: number; // normalized 0..1
  defaultValue?: number;
  size?: number;
  accentColor?: string;
  bipolar?: boolean;
  readout?: string;
  onChange: (next: number) => void;
}

export function VdjRotaryKnob({
  label,
  value,
  defaultValue = 0.5,
  size = 36,
  accentColor = '#22D3EE',
  bipolar = false,
  readout,
  onChange,
}: VdjRotaryKnobProps) {
  const dragRef = useRef<{ startY: number; startVal: number } | null>(null);
  const clamped = Math.max(0, Math.min(1, value));
  const minDeg = -135;
  const maxDeg = 135;
  const deg = minDeg + clamped * (maxDeg - minDeg);

  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.4;

  const degToRad = (d: number) => ((d - 90) * Math.PI) / 180;
  const arcPath = (startD: number, endD: number) => {
    const s = degToRad(startD);
    const e = degToRad(endD);
    const x1 = cx + r * Math.cos(s);
    const y1 = cy + r * Math.sin(s);
    const x2 = cx + r * Math.cos(e);
    const y2 = cy + r * Math.sin(e);
    const large = Math.abs(endD - startD) > 180 ? 1 : 0;
    const sweep = endD >= startD ? 1 : 0;
    return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${large} ${sweep} ${x2.toFixed(2)} ${y2.toFixed(2)}`;
  };

  const ptrRad = degToRad(deg);
  const px1 = cx + r * 0.28 * Math.cos(ptrRad);
  const py1 = cy + r * 0.28 * Math.sin(ptrRad);
  const px2 = cx + r * 0.72 * Math.cos(ptrRad);
  const py2 = cy + r * 0.72 * Math.sin(ptrRad);

  return (
    <div className="flex flex-col items-center gap-0.5 select-none">
      <div
        onPointerDown={(e) => {
          dragRef.current = { startY: e.clientY, startVal: clamped };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          const dy = dragRef.current.startY - e.clientY;
          const next = Math.max(0, Math.min(1, dragRef.current.startVal + dy / 95));
          onChange(next);
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
        onDoubleClick={() => onChange(defaultValue)}
        className="cursor-ns-resize touch-none"
        title={`${label} (drag vertically, double-click to reset)`}
      >
        <svg width={size} height={size} className="overflow-visible">
          <path
            d={arcPath(minDeg, maxDeg)}
            fill="none"
            stroke="#141519"
            strokeWidth={3}
            strokeLinecap="round"
          />
          <path
            d={bipolar ? arcPath(0, deg) : arcPath(minDeg, deg)}
            fill="none"
            stroke={accentColor}
            strokeWidth={2.5}
            strokeLinecap="round"
          />
          <circle
            cx={cx}
            cy={cy}
            r={r * 0.78}
            fill="#2B2D32"
            stroke="#101114"
            strokeWidth={1.5}
          />
          <line
            x1={px1}
            y1={py1}
            x2={px2}
            y2={py2}
            stroke="#F8FAFC"
            strokeWidth={2}
            strokeLinecap="round"
          />
        </svg>
      </div>
      <span className="text-[9px] font-mono tracking-wider text-slate-400 uppercase leading-none">
        {label}
      </span>
      {readout && (
        <span className="text-[8px] font-mono text-slate-500 tabular-nums leading-none">
          {readout}
        </span>
      )}
    </div>
  );
}
