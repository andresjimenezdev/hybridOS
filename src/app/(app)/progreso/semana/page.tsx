import Link from "next/link";
import { Badge, Icon } from "@/components/icon";
import { SectionHeading } from "@/components/section-heading";
import { addDays, dateInTimeZone, isoWeekStart } from "@/lib/date";
import { createClient } from "@/lib/supabase/server";
import { weekReport } from "@/lib/week-report";
import { formatNumber } from "@/lib/training";
import { loadStrength, loadWeek, sessionIcon, targetSummary } from "@/lib/week";

function List({ title, items, tone }: { title: string; items: Array<{ id: string; name: string; detail: string }>; tone: "up" | "minus" | "pain" }) {
  if (!items.length) return null;
  return (
    <section className="mt-6">
      <h2 className="mb-3 text-[1.0625rem] font-medium">{title}</h2>
      <ul className="space-y-2">{items.map((item) => <li key={item.id}><Link className="row-pill" href={`/progreso/fuerza/${item.id}`}>{tone === "pain" ? null : <Badge name={tone} tone={tone === "up" ? "success" : "neutral"} />}<span className="min-w-0">{item.name}</span><span className={`ml-auto shrink-0 text-sm ${tone === "pain" ? "text-[var(--warning)]" : "text-[var(--muted)]"}`}>{item.detail}</span></Link></li>)}</ul>
    </section>
  );
}

export default async function WeekReportPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const { week } = await searchParams;
  const today = dateInTimeZone(new Date());
  const currentWeek = isoWeekStart(today);
  // Until Sunday the last full week says more than the one in progress.
  const initial = today === addDays(currentWeek, 6) ? currentWeek : addDays(currentWeek, -7);
  const requested = /^\d{4}-\d{2}-\d{2}$/.test(week ?? "") && !Number.isNaN(Date.parse(week!)) ? isoWeekStart(week!) : initial;
  const weekStart = requested > currentWeek ? currentWeek : requested;
  const supabase = await createClient();
  const [plans, strength, { data: cardio }] = await Promise.all([
    loadWeek(supabase, weekStart, 2),
    loadStrength(supabase, addDays(weekStart, -56)),
    supabase.from("cardio_sessions").select("distance_km,duration_seconds,performed_at").gte("performed_at", `${addDays(weekStart, -1)}T00:00:00Z`).lt("performed_at", `${addDays(weekStart, 8)}T00:00:00Z`),
  ]);
  const report = weekReport(strength.filter((session) => session.status === "completed").flatMap((session) => session.logs), weekStart);
  const trained = plans.filter((plan) => plan.scheduled_date < addDays(weekStart, 7) && plan.kind !== "rest");
  const next = plans.filter((plan) => plan.scheduled_date >= addDays(weekStart, 7) && plan.kind !== "rest");
  const outings = (cardio ?? []).filter((item) => isoWeekStart(dateInTimeZone(new Date(item.performed_at))) === weekStart);
  const km = outings.reduce((sum, item) => sum + (item.distance_km ?? 0), 0);
  const minutes = Math.round(outings.reduce((sum, item) => sum + item.duration_seconds, 0) / 60);
  const format = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", timeZone: "UTC" });
  const label = format.formatRange(new Date(`${weekStart}T12:00:00Z`), new Date(`${addDays(weekStart, 6)}T12:00:00Z`)).replaceAll(".", "");
  const metrics = [
    ["Sesiones", `${trained.filter((plan) => plan.status === "completed").length} de ${trained.length}`],
    ["Series", String(report.sets)],
    ["Volumen", formatNumber(report.volume, 0), "kg"],
    ["Cardio", km ? formatNumber(km, 1) : String(minutes), km ? "km" : "min"],
  ];

  return (
    <main>
      <SectionHeading eyebrow={`${weekStart === currentWeek ? "Esta semana · " : weekStart === addDays(currentWeek, -7) ? "Semana pasada · " : ""}${label}`} title="Resumen"
        action={<nav aria-label="Cambiar semana" className="flex gap-2"><Link aria-label="Semana anterior" className="icon-button" href={`/progreso/semana?week=${addDays(weekStart, -7)}`}><Icon name="chevronLeft" size={20} /></Link>{weekStart < currentWeek ? <Link aria-label="Semana siguiente" className="icon-button" href={`/progreso/semana?week=${addDays(weekStart, 7)}`}><Icon name="chevronRight" size={20} /></Link> : null}<Link aria-label="Volver a Progreso" className="icon-button" href="/progreso"><Icon name="close" size={20} /></Link></nav>} />
      <dl className="grid grid-cols-2 gap-2.5">{metrics.map(([name, value, unit]) => <div className="card p-4" key={name}><dt className="text-[0.9375rem] text-[#b8b8b8]">{name}</dt><dd className="mt-1 text-[1.75rem] font-medium leading-8">{value}{unit ? <span className="ml-1 text-[0.9375rem] font-normal text-[#b8b8b8]">{unit}</span> : null}</dd></div>)}</dl>
      {report.volumeChange !== null ? <p className="mt-3 text-sm text-[#c0c0c0]">{report.volumeChange === 0 ? "Mismo volumen que la semana anterior" : `${Math.abs(report.volumeChange)} % ${report.volumeChange > 0 ? "más" : "menos"} volumen que la semana anterior`}</p> : null}
      <List items={report.improved.map((item) => ({ ...item, detail: `+${formatNumber(item.gain, 1)} kg de 1RM` }))} title="Has subido" tone="up" />
      <List items={report.stuck.map((item) => ({ ...item, detail: "3 semanas igual" }))} title="Estancados" tone="minus" />
      <List items={report.pain.map((item) => ({ ...item, detail: "Molestias" }))} title="Para vigilar" tone="pain" />
      {report.sets && !report.improved.length && !report.stuck.length ? <p className="card mt-6 p-5 text-[0.9375rem] text-[var(--muted)]">Semana estable: sin marcas nuevas ni ejercicios estancados.</p> : null}
      <section className="mt-6">
        <h2 className="mb-3 text-[1.0625rem] font-medium">{weekStart === addDays(currentWeek, -7) ? "Esta semana toca" : "La semana siguiente"}</h2>
        {next.length ? <ul className="space-y-2">{next.map((plan) => <li className="row-pill" key={plan.id}><span className="w-8 shrink-0 text-sm capitalize text-[var(--muted)]">{new Intl.DateTimeFormat("es-ES", { weekday: "short", timeZone: "UTC" }).format(new Date(`${plan.scheduled_date}T12:00:00Z`))}</span><Icon name={sessionIcon(plan.kind)} size={20} /><span className="min-w-0 truncate">{plan.title}</span><span className="ml-auto shrink-0 text-sm text-[var(--muted)]">{targetSummary(plan)}</span></li>)}</ul> : <p className="card p-5 text-[0.9375rem] text-[var(--muted)]">Todavía no hay nada planificado.</p>}
      </section>
    </main>
  );
}
