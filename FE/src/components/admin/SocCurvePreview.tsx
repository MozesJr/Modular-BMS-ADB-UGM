import type { SocPoint } from "@/lib/battery-thresholds";

// Pratinjau kecil kurva tegangan → SoC (SVG, tanpa lib). Titik yang belum lengkap diabaikan.
export default function SocCurvePreview({ points }: { points: SocPoint[] }) {
  const valid = points.filter(([v, s]) => Number.isFinite(v) && Number.isFinite(s));
  if (valid.length < 2) return null;
  const sorted = [...valid].sort((a, b) => a[0] - b[0]);
  const minV = sorted[0][0];
  const maxV = sorted[sorted.length - 1][0];
  const x = (v: number) => ((v - minV) / (maxV - minV || 1)) * 100;
  const y = (s: number) => 38 - (Math.min(100, Math.max(0, s)) / 100) * 36;
  return (
    <figure>
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-24 w-full rounded-lg bg-gray-50 dark:bg-gray-800/50" role="img" aria-label="Pratinjau kurva SoC">
        <polyline points={sorted.map(([v, s]) => `${x(v)},${y(s)}`).join(" ")} fill="none" stroke="#465fff" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="mt-1 flex justify-between text-[10px] text-gray-400">
        <span>{minV} V · 0%</span>
        <span>{maxV} V · 100%</span>
      </figcaption>
    </figure>
  );
}
