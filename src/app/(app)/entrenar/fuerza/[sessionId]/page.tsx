import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { WorkoutClient, type WorkoutExercise, type WorkoutSet } from "./workout-client";
import { dateInTimeZone } from "@/lib/date";
import { progression } from "@/lib/training";
import { acceptPlanUpdate, rejectPlanUpdate } from "./plan-update-actions";

type CurrentLog = { id: string; exercise_id: string; position: number; target_sets: number | null; target_reps_min: number | null; target_reps_max: number | null; target_duration_min_seconds: number | null; target_duration_max_seconds: number | null; target_rir: number | null; target_rir_min: number | null; target_rir_max: number | null; rest_seconds: number | null; feeling: number | null; has_pain: boolean; notes: string | null; completed: boolean; exercises: { name: string; muscle_group: string; equipment: string; history: Array<Omit<HistoricLog, "exercise_id">> } | null; strength_sets: WorkoutSet[] };
type HistoricLog = { exercise_id: string; created_at: string; strength_sets: Array<{ weight_kg: number | null; reps: number | null; duration_seconds: number | null; set_number: number; completed: boolean }>; strength_sessions: { started_at: string } | null };

export default async function StrengthSessionPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  const supabase = await createClient();
  const previousSets = "history:strength_exercise_logs(created_at,strength_sets(weight_kg,reps,duration_seconds,set_number,completed),strength_sessions!inner(started_at))";
  const [{ data: session }, { data: logsData, error }] = await Promise.all([
    supabase.from("strength_sessions").select("id,name,status,planned_sessions(import_status,review_message)").eq("id", sessionId).maybeSingle(),
    // Only the latest results of each exercise travel, not the whole history.
    supabase.from("strength_exercise_logs").select(`id,exercise_id,position,target_sets,target_reps_min,target_reps_max,target_duration_min_seconds,target_duration_max_seconds,target_rir,target_rir_min,target_rir_max,rest_seconds,feeling,has_pain,notes,completed,exercises(name,muscle_group,equipment,${previousSets}),strength_sets(id,set_number,weight_kg,reps,duration_seconds,rir,completed)`)
      .eq("strength_session_id", sessionId).order("position")
      .eq("exercises.history.strength_sessions.status", "completed")
      .order("strength_sessions(started_at)", { referencedTable: "exercises.history", ascending: false })
      .limit(6, { referencedTable: "exercises.history" }),
  ]);
  if (!session) notFound();
  if (session.status !== "in_progress") redirect("/progreso/fuerza");
  if (error) throw new Error("No se pudo cargar el entrenamiento.");
  const logs = (logsData ?? []) as unknown as CurrentLog[];
  const history = logs.flatMap((log) => (log.exercises?.history ?? []).map((item) => ({ ...item, exercise_id: log.exercise_id })));
  const today = dateInTimeZone(new Date());
  const latest = new Map<string, HistoricLog & { date: string }>();
  for (const log of history) {
    const date = dateInTimeZone(new Date(log.strength_sessions?.started_at ?? log.created_at));
    if (!log.strength_sets.some((set) => set.completed) || (latest.get(log.exercise_id)?.date ?? "") >= date) continue;
    latest.set(log.exercise_id, { ...log, date });
  }
  const exercises: WorkoutExercise[] = logs.map(({ exercises: exercise, ...log }) => {
    const previous = latest.get(log.exercise_id);
    return {
      ...log, name: exercise?.name ?? "Ejercicio", muscle: exercise?.muscle_group ?? "", equipment: exercise?.equipment ?? null,
      sets: [...log.strength_sets].sort((a, b) => a.set_number - b.set_number),
      previous: (previous?.strength_sets ?? []).filter((set) => set.completed).toSorted((a, b) => a.set_number - b.set_number),
      increase: progression({ previous: previous ? { date: previous.date, sets: previous.strength_sets } : null, targetSets: log.target_sets, repsMax: log.target_reps_max, equipment: exercise?.equipment, today }),
    };
  });
  const plan = Array.isArray(session.planned_sessions) ? session.planned_sessions[0] : session.planned_sessions;
  const notice = plan?.import_status === "update_available" ? (
    <aside className="card mb-5 p-5"><p className="font-medium text-[var(--warning)]">Actualización disponible</p><p className="mt-1 text-[0.9375rem] text-[var(--muted)]">{plan.review_message ?? "La planificación cambió mientras entrenabas."}</p><div className="mt-4 grid grid-cols-2 gap-2.5"><form action={rejectPlanUpdate.bind(null, sessionId)}><button className="secondary-button w-full" type="submit">Mantener</button></form><form action={acceptPlanUpdate.bind(null, sessionId)}><button className="primary-button w-full" type="submit">Aceptar</button></form></div></aside>
  ) : null;
  return <WorkoutClient initialExercises={exercises} notice={notice} sessionId={session.id} sessionName={session.name} />;
}
