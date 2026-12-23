import Link from "next/link";
import { addTemplateExercise, createTemplate, planTemplateToday, removeTemplateExercise, startStrengthSession } from "../actions";
import { Badge, Icon } from "@/components/icon";
import { SectionHeading } from "@/components/section-heading";
import { SubmitButton } from "@/components/submit-button";
import { addDays, dateInTimeZone, isoWeekStart } from "@/lib/date";
import { normalizeExternalKey } from "@/lib/google/contracts";
import { createClient } from "@/lib/supabase/server";

type Exercise = { id: string; name: string };
type TemplateExercise = { id: string; position: number; target_sets: number; target_reps_min: number | null; target_reps_max: number | null; target_duration_min_seconds: number | null; target_duration_max_seconds: number | null; exercises: { name: string } | null };
type Template = { id: string; name: string; estimated_duration_minutes: number | null; workout_template_exercises: TemplateExercise[] };
type CompletedSession = { id: string; name: string; workout_template_id: string | null; completed_at: string | null };

export default async function TemplatesPage() {
  const supabase = await createClient();
  const weekStart = isoWeekStart(dateInTimeZone(new Date()));
  const [{ data: templatesData }, { data: exercisesData }, { data: active }, { data: completedData }] = await Promise.all([
    supabase.from("workout_templates").select("id,name,estimated_duration_minutes,workout_template_exercises(id,position,target_sets,target_reps_min,target_reps_max,target_duration_min_seconds,target_duration_max_seconds,exercises(name))").eq("is_active", true).order("created_at"),
    supabase.from("exercises").select("id,name").eq("is_active", true).order("name"),
    supabase.from("strength_sessions").select("id").eq("status", "in_progress").maybeSingle(),
    supabase.from("strength_sessions").select("id,name,workout_template_id,completed_at").eq("status", "completed").gte("completed_at", `${addDays(weekStart, -1)}T00:00:00Z`).order("completed_at", { ascending: false }),
  ]);
  const templates = (templatesData ?? []) as unknown as Template[];
  const exercises = (exercisesData ?? []) as Exercise[];
  const completedThisWeek = new Map<string, CompletedSession>();
  for (const session of (completedData ?? []) as CompletedSession[]) {
    if (!session.completed_at || dateInTimeZone(new Date(session.completed_at)) < weekStart) continue;
    for (const key of [session.workout_template_id, normalizeExternalKey(session.name)]) if (key && !completedThisWeek.has(key)) completedThisWeek.set(key, session);
  }

  return (
    <main>
      <SectionHeading action={<Link aria-label="Volver a la semana" className="icon-button" href="/entrenar"><Icon name="close" size={20} /></Link>} eyebrow="Fuerza" title="Plantillas" />
      <section className="space-y-3">{templates.map((template) => {
        const items = [...template.workout_template_exercises].sort((a, b) => a.position - b.position);
        const completed = completedThisWeek.get(template.id) ?? completedThisWeek.get(normalizeExternalKey(template.name));
        return <article className="card p-5" key={template.id}>
          <div className="flex items-start justify-between gap-3"><div><h2 className="text-xl font-medium">{template.name}</h2><p className="mt-1 text-sm text-[var(--muted)]">{items.length} ejercicios · ~{template.estimated_duration_minutes ?? 60} min</p></div>{completed ? <span className="flex shrink-0 items-center gap-1.5 text-sm text-[var(--success)]"><Badge name="check" />Hecha</span> : null}</div>
          {items.length ? <ol className="mt-5 space-y-2 border-t border-[var(--line)] pt-4">{items.map((item) => <li className="flex items-center justify-between gap-3 text-sm" key={item.id}><span className="min-w-0">{item.position}. {item.exercises?.name}</span><div className="flex shrink-0 items-center gap-3"><span className="shrink-0 text-[var(--muted)]">{item.target_sets} × {item.target_duration_min_seconds !== null ? `${item.target_duration_min_seconds}–${item.target_duration_max_seconds} s` : `${item.target_reps_min}–${item.target_reps_max}`}</span><form action={removeTemplateExercise}><input name="id" type="hidden" value={item.id} /><button aria-label={`Quitar ${item.exercises?.name}`} className="-my-2 -mr-3 grid h-11 w-11 place-items-center text-[var(--muted)]" type="submit"><Icon name="close" size={18} /></button></form></div></li>)}</ol> : <p className="mt-4 text-sm text-[var(--warning)]">Añade ejercicios antes de iniciar.</p>}
          {completed ? <Link className="secondary-button mt-5 w-full" href={`/entrenar/fuerza/${completed.id}/resumen`}>Ver resumen</Link> : <div className="mt-5 grid grid-cols-2 gap-3"><form action={planTemplateToday}><input name="template_id" type="hidden" value={template.id} /><input name="template_name" type="hidden" value={template.name} /><button className="secondary-button w-full" type="submit">Planificar hoy</button></form><form action={startStrengthSession}><input name="template_id" type="hidden" value={template.id} /><SubmitButton className="primary-button w-full" disabled={!items.length || Boolean(active)}>Empezar</SubmitButton></form></div>}
          <details className="mt-4 border-t border-[var(--line)] pt-4"><summary className="min-h-11 text-sm font-medium">Añadir ejercicio</summary><form action={addTemplateExercise} className="grid gap-3 pt-3 sm:grid-cols-2"><input name="template_id" type="hidden" value={template.id} /><select className="field sm:col-span-2" name="exercise_id" required><option value="">Selecciona ejercicio</option>{exercises.map((exercise) => <option key={exercise.id} value={exercise.id}>{exercise.name}</option>)}</select><input className="field" name="sets" min="1" max="20" placeholder="Series" type="number" defaultValue="3" /><div className="grid grid-cols-2 gap-2"><input className="field" name="reps_min" min="1" placeholder="Reps mín." type="number" defaultValue="6" /><input className="field" name="reps_max" min="1" placeholder="Reps máx." type="number" defaultValue="8" /></div><input className="field" name="rir" min="0" max="10" step="0.5" placeholder="RIR" type="number" defaultValue="3" /><input className="field" name="rest" min="0" max="1800" placeholder="Descanso (s)" type="number" defaultValue="120" /><button className="primary-button sm:col-span-2" type="submit">Añadir</button></form></details>
        </article>;
      })}</section>
      <details className="card mt-3 p-5"><summary className="min-h-11 font-medium">Nueva plantilla</summary><form action={createTemplate} className="mt-4 grid gap-3 sm:grid-cols-[1fr_10rem]"><input className="field" name="name" placeholder="Nombre" required /><input className="field" name="duration" min="1" max="360" type="number" defaultValue="60" /><button className="primary-button sm:col-span-2" type="submit">Crear plantilla</button></form></details>
      <Link className="secondary-button mt-6 w-full" href="/entrenar/ejercicios">Gestionar ejercicios</Link>
    </main>
  );
}
