import Link from "next/link";
import { Badge, Icon } from "@/components/icon";
import { SectionHeading } from "@/components/section-heading";
import { addDays, dateInTimeZone, isoWeekStart } from "@/lib/date";
import { createClient } from "@/lib/supabase/server";
import { loadWeek, resultSummary, sessionIcon, targetSummary, type WeekPlan } from "@/lib/week";

function weekLabel(start: string) {
  const format = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", timeZone: "UTC" });
  return format.formatRange(new Date(`${start}T12:00:00Z`), new Date(`${addDays(start, 6)}T12:00:00Z`)).replaceAll(".", "");
}

function rowDetail(session: WeekPlan | undefined, isToday: boolean) {
  if (!session) return isToday ? "Hoy" : "";
  if (session.status === "completed") return ["Hecho", resultSummary(session)].filter(Boolean).join(" · ");
  const state = session.status === "in_progress" ? "En curso" : session.status === "skipped" ? "Omitido" : isToday ? "Hoy" : "";
  return [state, targetSummary(session)].filter(Boolean).join(" · ");
}

export default async function WeekPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const today = dateInTimeZone(new Date());
  const currentWeek = isoWeekStart(today);
  const { week } = await searchParams;
  const weekStart = /^\d{4}-\d{2}-\d{2}$/.test(week ?? "") && !Number.isNaN(Date.parse(week!)) ? isoWeekStart(week!) : currentWeek;
  const supabase = await createClient();
  const [sessions, { data: partnerData }] = await Promise.all([loadWeek(supabase, weekStart), supabase.rpc("partner_activity", { week_start: weekStart })]);
  const partners = (partnerData ?? []) as Array<{ partner_id: string; partner_name: string; trained_on: string[] }>;
  const workouts = sessions.filter((session) => session.kind !== "rest");
  const rows = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index)).flatMap((date) => {
    const planned = sessions.filter((session) => session.scheduled_date === date);
    return (planned.length ? planned : [undefined]).map((session) => ({ date, session }));
  });
  const title = weekStart === currentWeek ? "Esta semana" : weekStart === addDays(currentWeek, 7) ? "Próxima semana" : weekStart === addDays(currentWeek, -7) ? "Semana pasada" : "Semana";

  return (
    <main>
      <SectionHeading eyebrow={`${weekLabel(weekStart)} · ${workouts.filter((session) => session.status === "completed").length} de ${workouts.length} hechas`} title={title}
        action={<nav aria-label="Cambiar semana" className="flex gap-2"><Link aria-label="Semana anterior" className="icon-button" href={`/entrenar?week=${addDays(weekStart, -7)}`}><Icon name="chevronLeft" size={20} /></Link><Link aria-label="Semana siguiente" className="icon-button" href={`/entrenar?week=${addDays(weekStart, 7)}`}><Icon name="chevronRight" size={20} /></Link></nav>} />
      <ul className="space-y-2">
        {rows.map(({ date, session }, index) => {
          const isToday = date === today;
          const completed = session?.status === "completed";
          const result = completed ? session.strength_sessions.find((item) => item.status === "completed") : undefined;
          const detail = rowDetail(session, isToday);
          const muted = isToday ? "text-[#555]" : "text-[var(--muted)]";
          return (
            <li key={session?.id ?? date}>
              <Link className={`flex min-h-[4.25rem] items-center gap-3.5 rounded-[1.625rem] border px-4.5 py-2.5 ${isToday ? "border-white bg-white text-black" : "border-[var(--line)]"}`} href={result ? `/entrenar/fuerza/${result.id}/resumen` : `/hoy?day=${date}`}>
                <span className={`w-8 shrink-0 text-center text-[0.8125rem] capitalize leading-4 ${muted}`}>{rows[index - 1]?.date === date ? <span className="sr-only">Mismo día</span> : <>{new Intl.DateTimeFormat("es-ES", { weekday: "short", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`))}<span className={`block text-lg font-medium leading-5 ${isToday ? "text-black" : "text-white"}`}>{Number(date.slice(8))}</span></>}</span>
                <span className={muted}><Icon name={sessionIcon(session?.kind ?? "rest")} /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-[1.0625rem] leading-6">{session?.title ?? "Libre"}</span>{detail ? <span className={`block text-sm ${muted}`}>{detail}</span> : null}</span>
                {completed ? <Badge name="check" size={24} /> : session && session.kind !== "rest" ? <span className={muted}><Icon name="chevronRight" size={20} /></span> : null}
              </Link>
            </li>
          );
        })}
      </ul>
      {partners.map((partner) => <p className="card mt-4 flex items-center gap-3 px-4.5 py-4 text-[0.9375rem]" key={partner.partner_id}><span className="min-w-0 truncate">{partner.partner_name}</span><span className="ml-auto shrink-0 text-[var(--muted)]">{partner.trained_on.length ? `Ha entrenado ${partner.trained_on.map((date) => new Intl.DateTimeFormat("es-ES", { weekday: "short", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`))).join(", ")}` : "Aún no ha entrenado"}</span></p>)}
      <div className="mt-6 grid grid-cols-2 gap-2.5"><Link className="secondary-button" href={`/planificacion?week=${weekStart}`}>Editar semana</Link><Link className="secondary-button" href="/entrenar/plantillas">Plantillas</Link></div>
      <Link className="mt-2 flex min-h-12 items-center justify-center text-[var(--muted)]" href="/entrenar/cardio">Registrar cardio no planificado</Link>
      {weekStart !== currentWeek ? <Link className="flex min-h-12 items-center justify-center text-[var(--muted)]" href="/entrenar">Volver a esta semana</Link> : null}
    </main>
  );
}
