type Point = { label: string; value: number };

function scale(values: number[], size: number, padding: number) {
  const min = Math.min(...values);
  const range = Math.max(...values) - min;
  return (value: number) => range ? size - padding - ((value - min) / range) * (size - padding * 2) : size / 2;
}

function Line({ values, height, area }: { values: number[]; height: number; area?: boolean }) {
  const y = scale(values, 100, 10);
  const points = values.map((value, index) => ({ x: values.length > 1 ? (index / (values.length - 1)) * 100 : 50, y: y(value) }));
  const path = `M${points.map((point) => `${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(" L")}`;
  const last = points.at(-1)!;
  return (
    <div className="relative mr-1.5" style={{ height }}>
      <svg aria-hidden="true" className="absolute inset-0 h-full w-full overflow-visible" preserveAspectRatio="none" viewBox="0 0 100 100">
        {area ? <path d={`${path} L100 100 L0 100Z`} fill="#3d3d3d" /> : null}
        <path d={path} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current" style={{ left: `${last.x}%`, top: `${last.y}%` }} />
    </div>
  );
}

export function Sparkline({ values, height = 26 }: { values: number[]; height?: number }) {
  return values.length > 1 ? <Line height={height} values={values} /> : <div style={{ height }} />;
}

export function TrendChart({ points, label = "Evolución", unit = "" }: { points: Point[]; label?: string; unit?: string }) {
  if (points.length < 2) return <div className="flex h-28 items-center text-sm text-[var(--muted)]">Se necesitan al menos dos registros.</div>;
  const values = points.map((point) => point.value);
  const text = (value: number) => `${value.toLocaleString("es-ES")}${unit ? ` ${unit}` : ""}`;
  return (
    <div aria-label={`${label}: de ${text(values[0])} (${points[0].label}) a ${text(values.at(-1)!)} (${points.at(-1)!.label}). Mínimo ${text(Math.min(...values))}, máximo ${text(Math.max(...values))}.`} className="mt-3" role="img">
      <Line area height={110} values={values} />
      <div className="mt-2 flex justify-between text-[0.8125rem] text-[var(--muted)]"><span>{points[0].label}</span><span>{points.at(-1)!.label}</span></div>
    </div>
  );
}

/** Bars always start at zero, so their heights can be compared. */
export function BarChart({ points, label, unit = "", height = 84 }: { points: Point[]; label: string; unit?: string; height?: number }) {
  const max = Math.max(...points.map((point) => point.value), 0);
  return (
    <div aria-label={`${label}: ${points.map((point) => `${point.label}, ${point.value.toLocaleString("es-ES")}${unit ? ` ${unit}` : ""}`).join("; ")}`} className="mt-3.5 flex items-end gap-[min(6px,1.5%)]" role="img" style={{ height }}>
      {points.map((point, index) => <span className={`min-w-0 flex-1 rounded-md ${index === points.length - 1 ? "bg-white" : "bg-[#666]"}`} key={`${point.label}-${index}`} style={{ height: max ? `max(3px, ${(point.value / max) * 100}%)` : 3 }} />)}
    </div>
  );
}
