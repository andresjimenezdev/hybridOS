import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { WorkoutClient } from "./workout-client";
import { sortSets, type WorkoutExercise, type WorkoutSet } from "./workout";
import { dateInTimeZone } from "@/lib/date";
import { deloadWeight, formatNumber, isPlateau, progression } from "@/lib/training";
import { acceptPlanUpdate, rejectPlanUpdate } from "./plan-update-actions";

type CurrentLog = { id: string; exercise_id: string; position: number; target_sets: number | null; target_reps_min: number | null; target_reps_max: number | null; target_duration_min_seconds: number | null; target_duration_max_seconds: number | null; target_rir: number | null; target_rir_min: number | null; target_rir_max: number | null; rest_seconds: number | null; feeling: number | null; has_pain: boolean; notes: string | null; completed: boolean; exercises: { name: string; muscle_group: string; equipment: string; history: Array<Omit<HistoricLog, "exercise_id">> } | null; strength_sets: WorkoutSet[] };
type RecordRow = { exercise_id: string; best_max: number | null; top_weight: number };
type HistoricLog = { exercise_id: string; created_at: string; has_pain: boolean; strength_sets: Array<{ weight_kg: number | null; reps: number | null; duration_seconds: number | null; set_number: number; completed: boolean }>; strength_sessions: { started_at: string } | null };

export default async function StrengthSessionPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  const supabase = await createClient();
  const previousSets = "history:strength_exercise_logs(created_at,has_pain,strength_sets(weight_kg,reps,duration_seconds,set_number,completed),strength_sessions!inner(started_at))";
  const [{ data: session }, { data: logsData, error }, { data: recordData }, { data: options }] = await Promise.all([
    supabase.from("strength_sessions").select("id,name,status,planned_sessions(import_status,review_message)").eq("id", sessionId).maybeSingle(),
    // Only the latest results of each exercise travel, not the whole history.
    supabase.from("strength_exercise_logs").select(`id,exercise_id,position,target_sets,target_reps_min,target_reps_max,target_duration_min_seconds,target_duration_max_seconds,target_rir,target_rir_min,target_rir_max,rest_seconds,feeling,has_pain,notes,completed,exercises(name,muscle_group,equipment,${previousSets}),strength_sets(id,set_number,weight_kg,reps,duration_seconds,rir,completed,is_warmup)`)
      .eq("strength_session_id", sessionId).order("position")
      .eq("exercises.history.strength_sessions.status", "completed")
      .eq("exercises.history.strength_sets.is_warmup", false)
      .order("strength_sessions(started_at)", { referencedTable: "exercises.history", ascending: false })
      .limit(12, { referencedTable: "exercises.history" }),
    supabase.rpc("exercise_records"),
    supabase.from("exercises").select("id,name,muscle_group,equipment").eq("is_active", true).order("name"),
  ]);
  if (!session) notFound();
  if (session.status !== "in_progress") redirect("/progreso/fuerza");
  if (error) throw new Error("No se pudo cargar el entrenamiento.");
  const logs = (logsData ?? []) as unknown as CurrentLog[];
  const history = logs.flatMap((log) => (log.exercises?.history ?? []).map((item) => ({ ...item, exercise_id: log.exercise_id })));
  const now = new Date();
  const today = dateInTimeZone(now);
  const records = new Map(((recordData ?? []) as RecordRow[]).map((record) => [record.exercise_id, record]));
  const latest = new Map<string, HistoricLog & { date: string }>();
  for (const log of history) {
    const date = dateInTimeZone(new Date(log.strength_sessions?.started_at ?? log.created_at));
    if (!log.strength_sets.some((set) => set.completed) || (latest.get(log.exercise_id)?.date ?? "") >= date) continue;
    latest.set(log.exercise_id, { ...log, date });
  }
  const exercises: WorkoutExercise[] = logs.map(({ exercises: exercise, ...log }) => {
    const previous = latest.get(log.exercise_id);
    const increase = progression({ previous: previous ? { date: previous.date, pain: previous.has_pain, sets: previous.strength_sets } : null, targetSets: log.target_sets, repsMax: log.target_reps_max, equipment: exercise?.equipment, today });
    const stuck = !increase && isPlateau(history.filter((item) => item.exercise_id === log.exercise_id).map((item) => ({ date: dateInTimeZone(new Date(item.strength_sessions?.started_at ?? item.created_at)), sets: item.strength_sets })), today);
    const lighter = stuck && previous ? deloadWeight(previous.strength_sets, exercise?.equipment) : null;
    return {
      ...log, name: exercise?.name ?? "Ejercicio", muscle: exercise?.muscle_group ?? "", equipment: exercise?.equipment ?? null,
      sets: sortSets(log.strength_sets), record: records.get(log.exercise_id) ?? null,
      previous: (previous?.strength_sets ?? []).filter((set) => set.completed).toSorted((a, b) => a.set_number - b.set_number),
      increase,
      advice: previous?.has_pain ? "La última vez anotaste molestias. No subas peso y, si vuelve a doler, cambia de ejercicio."
        : stuck ? `Llevas tres semanas sin mejorar aquí. ${lighter ? `Prueba hoy con ${formatNumber(lighter)} kg y vuelve a subir poco a poco` : "Prueba una semana más suave"}, o cambia de ejercicio un tiempo.` : null,
    };
  });
  const plan = Array.isArray(session.planned_sessions) ? session.planned_sessions[0] : session.planned_sessions;
  const notice = plan?.import_status === "update_available" ? (
    <aside className="card mb-5 p-5"><p className="font-medium text-[var(--warning)]">Actualización disponible</p><p className="mt-1 text-[0.9375rem] text-[var(--muted)]">{plan.review_message ?? "La planificación cambió mientras entrenabas."}</p><div className="mt-4 grid grid-cols-2 gap-2.5"><form action={rejectPlanUpdate.bind(null, sessionId)}><button className="secondary-button w-full" type="submit">Mantener</button></form><form action={acceptPlanUpdate.bind(null, sessionId)}><button className="primary-button w-full" type="submit">Aceptar</button></form></div></aside>
  ) : null;
  // Accepting a plan change or swapping an exercise alters the list, and the workout starts again from it.
  const structure = exercises.map((exercise) => `${exercise.id}:${exercise.exercise_id}:${exercise.target_sets}`).join();
  return <WorkoutClient initialExercises={exercises} key={structure} notice={notice} options={options ?? []} renderedAt={now.getTime()} sessionId={session.id} sessionName={session.name} />;
}
