import Link from "next/link";
import { Icon } from "@/components/icon";
import { SectionHeading } from "@/components/section-heading";
import { BarChart, Sparkline, TrendChart } from "@/components/trend-chart";
import { addDays, dateInTimeZone } from "@/lib/date";
import { dailyValues, round } from "@/lib/progress";
import { createClient } from "@/lib/supabase/server";
import { formatNumber } from "@/lib/training";

type Health = { id: string; measured_on: string; source: string; weight_kg: number | null; body_fat_percent: number | null; bmi: number | null; lean_body_mass_kg: number | null; resting_heart_rate: number | null; vo2_max: number | null; steps: number | null; active_calories: number | null; resting_calories: number | null; total_calories: number | null; sleep_minutes: number | null; notes: string | null };
type Measurement = { id: string; measured_on: string; waist_cm: number | null; chest_cm: number | null; arm_cm: number | null; thigh_cm: number | null; hip_cm: number | null };

function shortDate(date: string) {
  return new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short" }).format(new Date(`${date}T12:00:00Z`));
}

type Entry = { date: string; value: number };
const WEEKS = 12;

function duration(minutes: number) {
  return `${Math.floor(minutes / 60)} h ${String(Math.round(minutes % 60)).padStart(2, "0")}`;
}

/** Averages of up to seven consecutive records: daily readings are too noisy to compare. */
function weeklyAverages(entries: Entry[]) {
  return Array.from({ length: Math.ceil(entries.length / 7) }, (_, index) => entries.slice(Math.max(0, entries.length - (index + 1) * 7), entries.length - index * 7))
    .reverse().map((chunk) => chunk.reduce((sum, entry) => sum + entry.value, 0) / chunk.length);
}

function signed(value: number) {
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${formatNumber(Math.abs(value))}`;
}

function Tile({ title, entries, format, unit, bars, summary }: { title: string; entries: Entry[]; format: (value: number) => string; unit?: string; bars?: boolean; summary: (entries: Entry[]) => string }) {
  const last = entries.at(-1);
  const week = entries.slice(-7);
  return (
    <section className="card p-4"><h2 className="text-[0.9375rem] text-[#b8b8b8]">{title}</h2>
      <p className="mt-1.5 text-[1.75rem] font-medium leading-8">{last ? format(last.value) : "—"}{last && unit ? <span className="text-[0.9375rem] font-normal text-[#b8b8b8]"> {unit}</span> : null}</p>
      {last ? <>{bars ? <BarChart height={36} label={title} points={week.map((entry) => ({ label: shortDate(entry.date), value: entry.value }))} /> : <div className="mt-3.5"><Sparkline height={36} values={weeklyAverages(entries)} /></div>}<p className="mt-2.5 text-sm leading-5 text-[#c0c0c0]">{summary(entries)}</p></> : <p className="mt-2 text-sm text-[var(--muted)]">Sin datos</p>}
    </section>
  );
}

export default async function HealthPage() {
  const supabase = await createClient();
  const today = dateInTimeZone(new Date());
  const [{ data: healthData }, { data: measurementData }, { data: appleHealth }] = await Promise.all([
    supabase.from("health_metrics").select("id,measured_on,source,weight_kg,body_fat_percent,bmi,lean_body_mass_kg,resting_heart_rate,vo2_max,steps,active_calories,resting_calories,total_calories,sleep_minutes,notes").gte("measured_on", addDays(today, -WEEKS * 7)).order("measured_on", { ascending: false }),
    supabase.from("body_measurements").select("id,measured_on,waist_cm,chest_cm,arm_cm,thigh_cm,hip_cm").order("measured_on", { ascending: false }).limit(10),
    supabase.from("health_metrics").select("updated_at").eq("source", "apple_health").order("updated_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const health = (healthData ?? []) as Health[];
  const recent = health.slice(0, 14);
  const measurements = (measurementData ?? []) as Measurement[];
  const series = (key: "weight_kg" | "sleep_minutes" | "steps" | "resting_heart_rate" | "vo2_max"): Entry[] =>
    dailyValues(health.map((entry) => ({ date: entry.measured_on, source: entry.source, value: entry[key] })));
  const average = (entries: Entry[]) => entries.reduce((sum, entry) => sum + entry.value, 0) / entries.length;
  const change = (entries: Entry[], unit: string) => entries.length > 1 ? `${signed(round(entries.at(-1)!.value - entries[0].value))}${unit} en ${WEEKS} sem` : "Primer registro";
  const weeklyChange = (entries: Entry[], unit: string) => {
    const weeks = weeklyAverages(entries);
    return weeks.length > 1 ? `${signed(round(weeks.at(-1)! - weeks[0]))}${unit} en ${WEEKS} sem` : "Aún sin tendencia";
  };
  const weight = series("weight_kg");
  const updated = appleHealth ? `Apple Health · ${new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" }).format(new Date(appleHealth.updated_at))}` : "Registro manual";

  return (
    <main className="pb-24">
      <SectionHeading action={<Link aria-label="Ajustes" className="icon-button" href="/ajustes"><Icon name="settings" size={20} /></Link>} eyebrow={updated} title="Salud" />
      <section className="card px-4.5 py-4">
        <div className="flex items-end justify-between gap-3"><div><h2 className="text-[0.9375rem] text-[#b8b8b8]">Peso</h2><p className="mt-1 text-[2.125rem] font-medium leading-10">{formatNumber(weight.at(-1)?.value)} <span className="text-[1.0625rem] font-normal text-[#b8b8b8]">kg</span></p></div>{weight.length > 1 ? <p className="pb-1 text-[0.9375rem] text-[#c8c8c8]">{change(weight, " kg")}</p> : null}</div>
        <TrendChart label="Peso" points={weight.map((entry) => ({ label: shortDate(entry.date), value: entry.value }))} unit="kg" />
      </section>
      <div className="mt-2.5 grid grid-cols-2 gap-2.5">
        <Tile bars entries={series("sleep_minutes")} format={duration} summary={(entries) => `Media ${duration(average(entries.slice(-7)))}`} title="Sueño" />
        <Tile bars entries={series("steps")} format={(value) => formatNumber(value)} summary={(entries) => `Media ${formatNumber(average(entries.slice(-7)), 0)}`} title="Pasos" />
        <Tile entries={series("resting_heart_rate")} format={(value) => formatNumber(value)} summary={(entries) => weeklyChange(entries, " ppm")} title="Pulso en reposo" unit="ppm" />
        <Tile entries={series("vo2_max")} format={(value) => formatNumber(value)} summary={(entries) => weeklyChange(entries, "")} title="VO₂ máx." unit="est." />
      </div>

      <details className="mt-6"><summary className="flex min-h-12 cursor-pointer list-none items-center justify-between text-[1.0625rem] font-medium [&::-webkit-details-marker]:hidden">Registros recientes<Icon name="chevronDown" size={20} /></summary><div className="mt-2">{recent.length ? <div className="space-y-3">{recent.map((entry) => <article className="card p-5" key={entry.id}><div className="flex items-start justify-between"><div><p className="font-medium">{shortDate(entry.measured_on)}</p><p className="mt-1 text-sm text-[var(--muted)]">{entry.source === "apple_health" ? "Apple Health" : "Manual"}</p>{entry.weight_kg !== null ? <p className="mt-2 text-2xl font-medium">{formatNumber(entry.weight_kg)} kg</p> : null}{entry.lean_body_mass_kg !== null ? <p className="mt-1 text-sm text-[var(--muted)]">Masa libre {entry.lean_body_mass_kg} kg</p> : null}</div><div className="text-right text-sm leading-6 text-[var(--muted)]">{entry.body_fat_percent !== null ? <p>Grasa est. {entry.body_fat_percent}%</p> : null}{entry.bmi !== null ? <p>IMC est. {entry.bmi}</p> : null}{entry.resting_heart_rate !== null ? <p>FC reposo {entry.resting_heart_rate}</p> : null}{entry.vo2_max !== null ? <p>VO₂max est. {entry.vo2_max}</p> : null}</div></div><div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--muted)]">{entry.steps !== null ? <span>{entry.steps.toLocaleString("es-ES")} pasos</span> : null}{entry.sleep_minutes !== null ? <span>{formatNumber(entry.sleep_minutes / 60, 1)} h sueño</span> : null}{entry.active_calories !== null ? <span>{entry.active_calories} kcal activas</span> : null}{entry.resting_calories !== null ? <span>{entry.resting_calories} kcal reposo</span> : null}{entry.total_calories !== null ? <span>{entry.total_calories} kcal totales</span> : null}</div>{entry.notes ? <p className="mt-3 text-sm">{entry.notes}</p> : null}</article>)}</div> : <div className="card p-6 text-sm text-[var(--muted)]">Aún no hay métricas.</div>}</div></details>
      <details className="mt-2"><summary className="flex min-h-12 cursor-pointer list-none items-center justify-between text-[1.0625rem] font-medium [&::-webkit-details-marker]:hidden">Medidas corporales<Icon name="chevronDown" size={20} /></summary><div className="mt-2">{measurements.length ? <div className="space-y-3">{measurements.map((entry) => <article className="card p-5" key={entry.id}><p className="font-medium">{shortDate(entry.measured_on)}</p><div className="mt-3 grid grid-cols-3 gap-3 text-sm">{[["Cintura", entry.waist_cm], ["Pecho", entry.chest_cm], ["Brazo", entry.arm_cm], ["Muslo", entry.thigh_cm], ["Cadera", entry.hip_cm]].map(([label, measurement]) => measurement !== null ? <div key={String(label)}><p className="text-sm text-[var(--muted)]">{label}</p><p className="mt-1 font-medium">{measurement} cm</p></div> : null)}</div></article>)}</div> : <div className="card p-6 text-[var(--muted)]">Aún no hay medidas.</div>}</div></details>
      <div className="bottom-action"><Link className="primary-button" href="/salud/registrar"><Icon name="plus" size={20} />Registrar</Link></div>
    </main>
  );
}
