import Link from "next/link";
import { startStrengthSession } from "@/app/(app)/entrenar/actions";
import { Badge, Icon } from "@/components/icon";
import { MuscleFigure } from "@/components/muscle-figure";
import { PlanSync } from "@/components/plan-sync";
import { SubmitButton } from "@/components/submit-button";
import { addDays, dateInTimeZone, isoWeekStart, longSpanishDate } from "@/lib/date";
import { createClient } from "@/lib/supabase/server";
import { formatNumber, isPlateau, muscleTrend, progression, weeklySets, type Trend } from "@/lib/training";
import { exercisesOf, kindLabels, loadStrength, loadWeek, resultSummary, rpeRange, sessionIcon, targetSummary, weekSessions, type StrengthSession, type WeekPlan } from "@/lib/week";
import { DayTabs } from "./day-tabs";

const trendLabels = { up: "Subiendo", flat: "Se mantiene", down: "Bajando" } as const;
const trendIcons = { up: "up", flat: "minus", down: "down" } as const;

function dayLabel(date: string, today: string) {
  if (date === today) return "Entreno de hoy";
  const label = longSpanishDate(date);
  const text = date > today && date <= addDays(today, 6) ? label.split(",")[0] : label;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function MuscleCard({ muscle, done, next, total, trend }: { muscle: string; done: number; next: number; total: number; trend: Trend }) {
  const count = Math.min(total, 18);
  const share = (sets: number) => Math.round((sets / total) * count);
  return (
    <li className="card w-[9.75rem] shrink-0 snap-start p-4 pt-3.5">
      <MuscleFigure muscle={muscle} />
      <h3 className="mt-2 truncate text-xl font-medium leading-6">{muscle}</h3>
      <p className="mt-1 flex items-center gap-1.5 text-sm text-[#b8b8b8]">{trend ? <><Badge name={trendIcons[trend]} size={16} tone="neutral" />{trendLabels[trend]}</> : "Sin tendencia aún"}</p>
      <div aria-hidden="true" className="mt-3 flex justify-between">
        {Array.from({ length: count }, (_, index) => <span className={`h-1.5 w-1.5 rounded-full ${index < share(done) ? "bg-[#9a9a9a]" : index < share(done + next) ? "bg-white" : "bg-[#4d4d4d]"}`} key={index} />)}
      </div>
      <p className="mt-1.5 flex justify-between text-[0.8125rem] leading-4 text-[#c8c8c8]"><span>{done} {done === 1 ? "hecha" : "hechas"}</span>{next ? <span className="font-semibold text-white">+{next}</span> : null}<span><span className="sr-only">de </span>{total}</span></p>
    </li>
  );
}

function StrengthDetails({ session, strength, week, today }: { session: WeekPlan; strength: StrengthSession[]; week: ReturnType<typeof weekSessions>; today: string }) {
  const exercises = exercisesOf(session);
  const logs = strength.filter((item) => item.status === "completed").flatMap((item) => item.logs);
  if (!exercises.length) return <p className="mt-4 text-[var(--muted)]">Esta sesión todavía no tiene ejercicios.</p>;
  return (
    <>
      <ul aria-label="Series de la semana por músculo" className="full-bleed no-scrollbar relative mt-4 flex snap-x scroll-px-6 gap-2.5 overflow-x-auto px-6 sm:mx-0 sm:px-0">
        {weeklySets(week, session.id).map((item) => <MuscleCard key={item.muscle} {...item} trend={muscleTrend(logs, item.muscle, today)} />)}
      </ul>
      <ul className="mt-5 space-y-2">
        {exercises.map((item) => {
          const history = session.status === "completed" ? [] : logs.filter((log) => log.exercise_id === item.exercise_id && log.sets.some((set) => set.completed));
          const increase = progression({
            previous: history[0] ?? null, targetSets: item.target_sets,
            repsMax: item.target_reps_max, equipment: item.exercises?.equipment, today,
          });
          return (
            <li className="row-pill" key={item.id}>
              <span className="min-w-0">{item.exercises?.name ?? "Ejercicio"}</span>
              {increase ? <span className="flex shrink-0 items-center gap-1.5 text-[var(--success)]"><Badge name="up" /><span className="sr-only">Sube </span>{formatNumber(increase)} kg</span>
                : history[0]?.pain ? <span className="shrink-0 text-sm text-[var(--warning)]">Molestias</span>
                  : isPlateau(history, today) ? <span className="shrink-0 text-sm text-[var(--warning)]">Estancado</span> : null}
              <span className="ml-auto shrink-0 text-sm text-[var(--muted)]">{item.target_sets} series</span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function CardioDetails({ session }: { session: WeekPlan }) {
  const rpe = rpeRange(session);
  const rows = [["Objetivo", targetSummary(session)], ["RPE", rpe], ["Talk test", session.target_talk_test]].filter(([, value]) => value);
  return rows.length ? <dl className="mt-4 space-y-2">{rows.map(([label, value]) => <div className="row-pill" key={label}><dt className="text-[var(--muted)]">{label}</dt><dd className="ml-auto text-right">{value}</dd></div>)}</dl> : null;
}

function SessionAction({ session, hasActive }: { session: WeekPlan; hasActive: boolean }) {
  if (session.status !== "planned" || session.kind === "mobility" || session.kind === "rest") return null;
  if (session.kind !== "strength") return <Link className="primary-button" href={`/entrenar/cardio?planned=${session.id}`}>Registrar sesión</Link>;
  if (hasActive || !exercisesOf(session).length) return null;
  return (
    <form action={startStrengthSession}>
      <input name="template_id" type="hidden" value={session.workout_template_id ?? ""} /><input name="planned_id" type="hidden" value={session.id} />
      <SubmitButton className="primary-button" pendingLabel="Preparando…"><svg aria-hidden="true" height="16" viewBox="0 0 14 16" width="14"><path d="M1 1.5v13L13 8Z" fill="currentColor" stroke="currentColor" strokeLinejoin="round" strokeWidth="2" /></svg>Empezar entreno</SubmitButton>
    </form>
  );
}

function DayView({ date, today, plans, strength, active }: { date: string; today: string; plans: WeekPlan[]; strength: StrengthSession[]; active: { id: string; name: string } | null }) {
  const weekStart = isoWeekStart(date);
  const sessions = plans.filter((session) => session.scheduled_date === date);
  const week = weekSessions(plans, strength, weekStart);
  // The first session still to do owns the floating button; any other shows its own.
  const main = active ? null : sessions.find((session) => SessionAction({ session, hasActive: false }));

  return (
    <>
      {sessions.length ? null : (
        <>
          <p className="mt-1 flex items-center text-[0.9375rem] text-[var(--muted)]">Sin sesiones<PlanSync /></p>
          <section className="card mt-5 p-6"><Icon name="rest" size={32} /><h2 className="mt-4 text-xl font-medium">Día libre</h2><p className="mt-1 text-[var(--muted)]">No hay nada planificado.</p><Link className="secondary-button mt-5 w-full" href={`/planificacion?week=${weekStart}`}>Planificar una sesión</Link></section>
        </>
      )}
      {sessions.map((session, index) => {
        const result = session.strength_sessions.find((item) => item.status === "completed");
        const completed = session.status === "completed";
        const running = active && session.strength_sessions.some((item) => item.id === active.id);
        const detail = completed ? resultSummary(session) : session.kind === "strength" || session.kind === "mobility" ? targetSummary(session) : "";
        return (
          <section aria-label={session.title} className={index ? "mt-10 border-t border-[var(--line)] pt-6" : ""} key={session.id}>
            <div className={`flex items-center gap-1.5 text-[0.9375rem] text-[var(--muted)] ${index ? "" : "mt-1"}`}>
              <h2 className={index ? "page-title text-white" : "truncate"}>{session.title}</h2>
              {detail ? <span className="ml-1.5 flex shrink-0 items-center gap-1.5"><Icon name="clock" size={16} />{detail}</span> : null}
              {completed ? <span className="ml-1.5 flex shrink-0 items-center gap-1.5 text-[var(--success)]"><Badge name="check" />Hecho</span> : running ? <span className="ml-1.5 shrink-0 text-[var(--success)]">En curso</span> : null}
              {index ? null : <PlanSync />}
            </div>
            {session.import_status === "needs_review" ? <div className="card mt-4 p-4 text-[0.9375rem] text-[var(--warning)]"><p>{session.review_message ?? "Este entrenamiento necesita revisión."}</p><Link className="mt-1 inline-flex min-h-11 items-center underline underline-offset-4" href="/entrenar/ejercicios">Revisar ejercicios</Link></div> : null}
            {session.import_status === "update_available" ? <p className="card mt-4 p-4 text-[0.9375rem] text-[var(--warning)]">Hay una actualización disponible para este entrenamiento. No se aplicará mientras esté activo.</p> : null}
            {session.kind === "strength" ? <StrengthDetails session={session} strength={strength} today={today} week={week} />
              : session.kind === "mobility" || session.kind === "rest" ? <div className="card mt-4 flex items-center gap-4 p-5"><Icon name={sessionIcon(session.kind)} size={28} /><p className="text-lg">{kindLabels[session.kind]}</p></div>
                : <CardioDetails session={session} />}
            {session.notes ? <p className="mt-4 text-[0.9375rem] leading-6 text-[var(--muted)]">{session.notes}</p> : null}
            {result ? <Link className="secondary-button mt-5 w-full" href={`/entrenar/fuerza/${result.id}/resumen`}>Ver resumen</Link> : null}
            {session.id !== main?.id ? <div className="mt-5 flex justify-center empty:hidden"><SessionAction hasActive={Boolean(active)} session={session} /></div> : null}
          </section>
        );
      })}
      {active ? <div className="bottom-action"><Link className="primary-button" href={`/entrenar/fuerza/${active.id}`}>Continuar {active.name}</Link></div>
        : main ? <div className="bottom-action"><SessionAction hasActive={false} session={main} /></div> : null}
    </>
  );
}

export default async function TodayPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const { day } = await searchParams;
  const today = dateInTimeZone(new Date());
  const requested = /^\d{4}-\d{2}-\d{2}$/.test(day ?? "") && !Number.isNaN(Date.parse(day!)) ? day! : today;
  const currentWeek = isoWeekStart(today);
  const requestedWeek = isoWeekStart(requested);
  // The strip covers the next seven days, which can reach into next week.
  const elsewhere = requested < currentWeek || requested >= addDays(currentWeek, 14);
  const since = addDays(today, -56);
  const supabase = await createClient();
  const [upcoming, other, strength, { data: active }] = await Promise.all([
    loadWeek(supabase, currentWeek, 2),
    elsewhere ? loadWeek(supabase, requestedWeek) : [],
    loadStrength(supabase, requestedWeek < since ? requestedWeek : since),
    supabase.from("strength_sessions").select("id,name").eq("status", "in_progress").maybeSingle(),
  ]);
  const plans = [...upcoming, ...other];
  const days = [...new Set([requested, ...Array.from({ length: 7 }, (_, index) => addDays(today, index))])].sort().map((date) => ({
    date, label: dayLabel(date, today), weekStart: isoWeekStart(date),
    content: <DayView active={active} date={date} plans={plans} strength={strength} today={today} />,
  }));

  return <main className="pb-24"><DayTabs days={days} today={today} /></main>;
}
