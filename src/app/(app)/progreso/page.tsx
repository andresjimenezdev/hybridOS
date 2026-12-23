import Link from "next/link";
import { Badge } from "@/components/icon";
import { SectionHeading } from "@/components/section-heading";
import { BarChart, Sparkline, TrendChart } from "@/components/trend-chart";
import { formatPace } from "@/lib/cardio";
import { dateInTimeZone, isoWeekStart } from "@/lib/date";
import { dailyValues, fillWeeks, progressRanges, rangeStart, round, weeklyTotals, type ProgressRange } from "@/lib/progress";
import { createClient } from "@/lib/supabase/server";
import { estimatedMax, formatNumber, type LoggedSet } from "@/lib/training";

type StrengthSession = { started_at: string; strength_exercise_logs: Array<{ exercise_id: string; exercises: { name: string } | null; strength_sets: LoggedSet[] }> };
type CardioSession = { kind: string; performed_at: string; duration_seconds: number; distance_km: number | null; average_pace_seconds: number | null; rpe: number | null; average_heart_rate: number | null };
type Health = { measured_on: string; source: string; weight_kg: number | null };
type Measurement = { measured_on: string; waist_cm: number | null };
type Planned = { kind: string; status: string };

function chartLabel(date: string) {
  return new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short" }).format(new Date(`${date.slice(0, 10)}T12:00:00Z`));
}

type Week = { date: string; value: number };

/** The week in progress would always look like a drop, so the headline is the last full one. */
function weekSummary(totals: Week[], currentWeek: string) {
  const weeks = fillWeeks(totals, currentWeek);
  const finished = weeks.filter((week) => week.date < currentWeek);
  const shown = finished.length ? finished : weeks;
  const [before, last] = [shown.at(-2)?.value, shown.at(-1)?.value];
  return { weeks: shown.slice(-26), value: last ?? 0, label: finished.length ? "la última semana completa" : "esta semana", change: before && last !== undefined ? Math.round((last / before - 1) * 100) : null };
}

function WeekCard({ title, summary, unit, footer }: { title: string; summary: ReturnType<typeof weekSummary>; unit: string; footer?: string }) {
  return (
    <section className="card px-4.5 py-4">
      <div className="flex items-end justify-between gap-3"><div><h2 className="text-[0.9375rem] text-[#b8b8b8]">{title} de {summary.label}</h2><p className="mt-1 text-[2.125rem] font-medium leading-10">{formatNumber(summary.value, 1)} <span className="text-[1.0625rem] font-normal text-[#b8b8b8]">{unit}</span></p></div>
        {summary.change ? <p className={`flex shrink-0 items-center gap-1.5 pb-1 text-[0.9375rem] ${summary.change > 0 ? "text-[var(--success)]" : "text-[#c8c8c8]"}`}><Badge name={summary.change > 0 ? "up" : "down"} tone={summary.change > 0 ? "success" : "neutral"} /><span className="sr-only">{summary.change > 0 ? "Sube" : "Baja"} </span>{Math.abs(summary.change)} %</p> : null}</div>
      {summary.weeks.length > 1 ? <BarChart label={`${title} por semana`} points={summary.weeks.map((week) => ({ label: chartLabel(week.date), value: round(week.value) }))} unit={unit} /> : <p className="mt-3 text-sm text-[var(--muted)]">La evolución aparecerá con más semanas.</p>}
      {footer ? <p className="mt-3 text-sm text-[#c0c0c0]">{footer}</p> : null}
    </section>
  );
}

function BodyCard({ title, entries, unit }: { title: string; entries: Week[]; unit: string }) {
  const change = entries.length > 1 ? round(entries.at(-1)!.value - entries[0].value) : null;
  return (
    <section className="card p-4"><h3 className="text-[0.9375rem] text-[#b8b8b8]">{title}</h3><p className="mt-1.5 text-[1.75rem] font-medium leading-8">{formatNumber(entries.at(-1)?.value)} <span className="text-[0.9375rem] font-normal text-[#b8b8b8]">{unit}</span></p>
      <TrendChart label={title} points={entries.map((entry) => ({ label: chartLabel(entry.date), value: entry.value }))} unit={unit} />
      {change !== null ? <p className="mt-2 text-sm text-[#c0c0c0]">{change > 0 ? "+" : change < 0 ? "−" : ""}{formatNumber(Math.abs(change))} {unit} en el periodo</p> : null}</section>
  );
}

export default async function ProgressPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const { range: rawRange } = await searchParams;
  const range: ProgressRange = progressRanges.some((item) => item.value === rawRange) ? rawRange as ProgressRange : "3m";
  const today = dateInTimeZone(new Date());
  const start = rangeStart(today, range);
  const supabase = await createClient();

  let strengthQuery = supabase.from("strength_sessions").select("started_at,strength_exercise_logs(exercise_id,exercises(name),strength_sets(set_number,weight_kg,reps,completed))").eq("strength_exercise_logs.strength_sets.is_warmup", false).eq("status", "completed").order("started_at");
  let cardioQuery = supabase.from("cardio_sessions").select("kind,performed_at,duration_seconds,distance_km,average_pace_seconds,rpe,average_heart_rate").order("performed_at");
  let healthQuery = supabase.from("health_metrics").select("measured_on,source,weight_kg").order("measured_on");
  let measurementQuery = supabase.from("body_measurements").select("measured_on,waist_cm").order("measured_on");
  let plannedQuery = supabase.from("planned_sessions").select("kind,status").lte("scheduled_date", today);
  if (start) {
    strengthQuery = strengthQuery.gte("started_at", `${start}T00:00:00Z`);
    cardioQuery = cardioQuery.gte("performed_at", `${start}T00:00:00Z`);
    healthQuery = healthQuery.gte("measured_on", start);
    measurementQuery = measurementQuery.gte("measured_on", start);
    plannedQuery = plannedQuery.gte("scheduled_date", start);
  }
  const [strengthResult, cardioResult, healthResult, measurementResult, plannedResult] = await Promise.all([
    strengthQuery, cardioQuery, healthQuery, measurementQuery, plannedQuery,
  ]);
  const strength = (strengthResult.data ?? []) as unknown as StrengthSession[];
  const cardio = (cardioResult.data ?? []) as CardioSession[];
  const health = (healthResult.data ?? []) as Health[];
  const measurements = (measurementResult.data ?? []) as Measurement[];
  const planned = (plannedResult.data ?? []) as Planned[];

  const strengthVolumes = strength.map((session) => ({
    date: session.started_at,
    value: session.strength_exercise_logs.flatMap((log) => log.strength_sets)
      .filter((set) => set.completed)
      .reduce((sum, set) => sum + (set.weight_kg ?? 0) * (set.reps ?? 0), 0),
  }));
  const currentWeek = isoWeekStart(today);
  const volume = weekSummary(weeklyTotals(strengthVolumes), currentWeek);
  const running = cardio.filter((session) => session.kind === "running");
  const measured = running.filter((session) => session.distance_km);
  const runningKm = measured.reduce((sum, session) => sum + (session.distance_km ?? 0), 0);
  const pace = runningKm > 0 ? Math.round(measured.reduce((sum, session) => sum + session.duration_seconds, 0) / runningKm) : null;
  const distance = weekSummary(weeklyTotals(running.map((session) => ({ date: session.performed_at, value: session.distance_km ?? 0 }))), currentWeek);
  const estimates = new Map<string, { name: string; values: number[] }>();
  for (const log of strength.flatMap((session) => session.strength_exercise_logs)) {
    const max = estimatedMax(log.strength_sets);
    if (max === null) continue;
    const entry = estimates.get(log.exercise_id) ?? { name: log.exercises?.name ?? "Ejercicio", values: [] };
    entry.values.push(max);
    estimates.set(log.exercise_id, entry);
  }
  const strongest = [...estimates.entries()].sort(([, a], [, b]) => b.values.length - a.values.length || b.values.at(-1)! - a.values.at(-1)!).slice(0, 5);
  const weightEntries = dailyValues(health.map((entry) => ({ date: entry.measured_on, source: entry.source, value: entry.weight_kg })));
  const waistEntries = measurements.flatMap((entry) => entry.waist_cm === null ? [] : [{ date: entry.measured_on, value: entry.waist_cm }]);

  const adherenceGroups = [
    { label: "Fuerza", kinds: ["strength"] },
    { label: "Cardio", kinds: ["running", "cycling_outdoor", "stationary_bike", "treadmill", "stair_machine", "walking", "other"] },
    { label: "Movilidad", kinds: ["mobility"] },
  ].map((group) => {
    const relevant = planned.filter((session) => group.kinds.includes(session.kind) && session.status !== "cancelled");
    return { ...group, planned: relevant.length, completed: relevant.filter((session) => session.status === "completed").length };
  });

  const rangeLabel = progressRanges.find((item) => item.value === range)!;
  return (
    <main>
      <SectionHeading eyebrow={rangeLabel.days ? `Últim${range === "4w" ? "as" : "os"} ${rangeLabel.label}` : "Todo el histórico"} title="Progreso" />
      <nav aria-label="Periodo" className="grid grid-cols-4 gap-1.5">{progressRanges.map((item) => <Link aria-current={range === item.value ? "true" : undefined} className={`grid h-11 place-items-center rounded-[0.9375rem] text-[0.9375rem] ${range === item.value ? "bg-white text-black" : "bg-[var(--surface)] text-[#c8c8c8]"}`} href={`/progreso?range=${item.value}`} key={item.value} scroll={false}>{item.label.replace("semanas", "sem")}</Link>)}</nav>
      <div className="mt-2.5 grid grid-cols-2 gap-2.5"><Link className="secondary-button" href="/progreso/semana">Resumen semanal</Link><Link className="secondary-button" href="/progreso/records">Récords</Link></div>

      <div className="mt-4"><WeekCard footer={`${strength.length} sesiones de fuerza en el periodo`} summary={volume} title="Volumen" unit="kg" /></div>

      <section className="mt-6"><div className="mb-2 flex items-center justify-between"><h2 className="text-[1.0625rem] font-medium">Fuerza máxima estimada</h2><Link className="flex min-h-11 items-center text-[0.9375rem] text-[var(--muted)]" href="/progreso/fuerza">Ver todo</Link></div>
        {strongest.length ? <ul className="space-y-2">{strongest.map(([id, { name, values }]) => { const change = Math.round(values.at(-1)! - values[0]); return <li key={id}><Link className="row-pill min-h-[3.625rem]" href={`/progreso/fuerza/${id}`}><span className="line-clamp-2 min-w-0 flex-1 leading-5">{name}</span><span className="w-14 shrink-0"><Sparkline values={values} /></span><span className="w-[3.75rem] shrink-0 text-right">{Math.round(values.at(-1)!)} kg</span><span className={`flex w-14 shrink-0 items-center justify-end gap-1 text-sm ${change > 0 ? "text-[var(--success)]" : "text-[var(--muted)]"}`}>{change ? <><Badge name={change > 0 ? "up" : "down"} size={16} tone={change > 0 ? "success" : "neutral"} /><span className="sr-only">{change > 0 ? "Sube" : "Baja"} </span>{Math.abs(change)} kg</> : "igual"}</span></Link></li>; })}</ul> : <p className="card p-5 text-[0.9375rem] text-[var(--muted)]">Aparecerá cuando completes series de hasta 12 repeticiones con peso.</p>}
      </section>

      <div className="mt-6"><WeekCard footer={`${formatNumber(runningKm, 1)} km en el periodo · ritmo medio ${formatPace(pace)} · ${cardio.length} sesiones de cardio`} summary={distance} title="Running" unit="km" /></div>

      <section className="mt-6"><h2 className="mb-3 text-[1.0625rem] font-medium">Cuerpo</h2><div className="grid grid-cols-2 gap-2.5"><BodyCard entries={weightEntries} title="Peso" unit="kg" /><BodyCard entries={waistEntries} title="Cintura" unit="cm" /></div></section>

      <section className="mt-6"><h2 className="mb-3 text-[1.0625rem] font-medium">Sesiones cumplidas</h2><dl className="space-y-3">{adherenceGroups.map((group) => <div className="grid grid-cols-[5rem_minmax(0,1fr)_4.5rem] items-center gap-2.5 text-[0.9375rem]" key={group.label}><dt>{group.label}</dt><dd aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-[#4d4d4d]"><span className="block h-full rounded-full bg-white" style={{ width: `${group.planned ? Math.min(100, (group.completed / group.planned) * 100) : 0}%` }} /></dd><dd className="whitespace-nowrap text-right text-[#c8c8c8]">{group.completed} de {group.planned}</dd></div>)}</dl></section>
    </main>
  );
}
