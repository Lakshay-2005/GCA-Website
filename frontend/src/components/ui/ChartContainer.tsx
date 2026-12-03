interface DataPoint {
  timestamp: string;
  value: number | null;
}

interface ChartContainerProps {
  title: string;
  points: DataPoint[];
  unit?: string;
  color?: string;
}

/** Lightweight trend chart with a readable textual summary alongside it (docs/12 §20). */
export function ChartContainer({ title, points, unit = "", color = "#B44A62" }: ChartContainerProps) {
  const values = points.map((p) => p.value).filter((v): v is number => v !== null);

  if (values.length === 0) {
    return (
      <div className="rounded-card border border-neutral-200 bg-surface p-4">
        <p className="text-card-heading text-neutral-900">{title}</p>
        <p className="mt-2 text-secondary text-neutral-500">No data available for this period.</p>
      </div>
    );
  }

  const min = Math.min(...values);
  const max = Math.max(...values);
  const avg = Math.round(values.reduce((a, b) => a + b, 0) / values.length);
  const range = max - min || 1;

  const width = 300;
  const height = 80;
  const step = width / Math.max(points.length - 1, 1);

  const path = points
    .map((p, i) => {
      const x = i * step;
      const y = p.value === null ? height / 2 : height - ((p.value - min) / range) * height;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <div className="rounded-card border border-neutral-200 bg-surface p-4">
      <p className="text-card-heading text-neutral-900">{title}</p>
      <svg viewBox={`0 0 ${width} ${height}`} className="mt-3 h-20 w-full" role="img" aria-label={`${title} trend chart`}>
        <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <p className="mt-2 text-secondary text-neutral-600">
        Average {avg}
        {unit}, ranging from {min}
        {unit} to {max}
        {unit} across {points.length} readings.
      </p>
    </div>
  );
}
