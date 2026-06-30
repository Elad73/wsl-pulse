"use client";

interface Props {
  data: number[];
  color?: string;
  width?: number;
  height?: number;
  max?: number;
}

export default function Sparkline({ data, color = "#7fdca4", width = 120, height = 32, max }: Props) {
  if (data.length < 2) return <svg width={width} height={height} />;
  const hi = max ?? Math.max(...data, 1);
  const lo = Math.min(...data, 0);
  const range = hi - lo || 1;
  const step = width / (data.length - 1);
  const pts = data.map((d, i) => `${(i * step).toFixed(1)},${(height - ((d - lo) / range) * height).toFixed(1)}`);
  const area = `0,${height} ${pts.join(" ")} ${width},${height}`;
  return (
    <svg width={width} height={height} className="overflow-visible">
      <polygon points={area} fill={color} opacity={0.12} />
      <polyline points={pts.join(" ")} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" />
      <circle cx={(data.length - 1) * step} cy={height - ((data[data.length - 1] - lo) / range) * height} r={2} fill={color} />
    </svg>
  );
}
