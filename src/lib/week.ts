import { cardioKindLabels, formatPace } from "@/lib/cardio";
import { addDays, dateInTimeZone } from "@/lib/date";
import type { createClient } from "@/lib/supabase/server";
import { formatNumber, type HistoryLog, type LoggedSet, type WeekSession } from "@/lib/training";
import type { IconName } from "@/components/icon";

type Client = Awaited<ReturnType<typeof createClient>>;

export type SessionExercise = {
  id: string; exercise_id: string; position: number; target_sets: number; target_reps_min: number | null; target_reps_max: number | null;
  target_duration_min_seconds: number | null; target_duration_max_seconds: number | null;
  exercises: { name: string; muscle_group: string; equipment: string } | null;
};
export type WeekPlan = {
  id: string; title: string; kind: string; scheduled_date: string; status: string; workout_template_id: string | null;
  target_duration_minutes: number | null; target_distance_km: number | null; target_pace_min_seconds: number | null; target_pace_max_seconds: number | null;
  target_rpe_min: number | null; target_rpe_max: number | null; target_talk_test: string | null; notes: string | null;
  import_status: string; review_message: string | null;
  planned_session_exercises: SessionExercise[];
  workout_templates: { estimated_duration_minutes: number | null; workout_template_exercises: SessionExercise[] } | null;
  strength_sessions: Array<{ id: string; status: string; duration_minutes: number | null }>;
  cardio_sessions: Array<{ distance_km: number | null; duration_seconds: number }>;
};

const exerciseFields = "id,exercise_id,position,target_sets,target_reps_min,target_reps_max,target_duration_min_seconds,target_duration_max_seconds,exercises(name,muscle_group,equipment)";

export const kindLabels: Record<string, string> = { strength: "Fuerza", mobility: "Movilidad", rest: "Descanso", ...cardioKindLabels };

export async function loadWeek(supabase: Client, weekStart: string, weeks = 1) {
  const { data, error } = await supabase.from("planned_sessions")
    .select(`id,title,kind,scheduled_date,status,workout_template_id,target_duration_minutes,target_distance_km,target_pace_min_seconds,target_pace_max_seconds,target_rpe_min,target_rpe_max,target_talk_test,notes,import_status,review_message,planned_session_exercises(${exerciseFields}),workout_templates(estimated_duration_minutes,workout_template_exercises(${exerciseFields})),strength_sessions(id,status,duration_minutes),cardio_sessions(distance_km,duration_seconds)`)
    .gte("scheduled_date", weekStart).lt("scheduled_date", addDays(weekStart, 7 * weeks)).neq("status", "cancelled")
    .order("scheduled_date").order("scheduled_time", { ascending: true }).order("created_at");
  if (error) throw new Error("No se pudo cargar la semana.");
  return (data ?? []) as unknown as WeekPlan[];
}

/** The imported snapshot wins over the template, which may have changed since. */
export function exercisesOf(session: WeekPlan) {
  const snapshot = session.planned_session_exercises;
  return (snapshot.length ? snapshot : session.workout_templates?.workout_template_exercises ?? []).toSorted((a, b) => a.position - b.position);
}

type StrengthRow = {
  id: string; status: string; started_at: string; planned_session_id: string | null;
  strength_exercise_logs: Array<{ exercise_id: string; has_pain: boolean; exercises: { name: string; muscle_group: string } | null; strength_sets: LoggedSet[] }>;
};
export type StrengthSession = { id: string; status: string; date: string; plannedId: string | null; logs: HistoryLog[] };

export async function loadStrength(supabase: Client, since: string) {
  const { data } = await supabase.from("strength_sessions")
    .select("id,status,started_at,planned_session_id,strength_exercise_logs(exercise_id,has_pain,exercises(name,muscle_group),strength_sets(set_number,weight_kg,reps,completed))")
    .eq("strength_exercise_logs.strength_sets.is_warmup", false)
    .in("status", ["completed", "in_progress"]).gte("started_at", `${since}T00:00:00Z`).order("started_at", { ascending: false });
  return ((data ?? []) as unknown as StrengthRow[]).map((session): StrengthSession => {
    const date = dateInTimeZone(new Date(session.started_at));
    return {
      id: session.id, status: session.status, date, plannedId: session.planned_session_id,
      logs: session.strength_exercise_logs.map((log) => ({ exercise_id: log.exercise_id, name: log.exercises?.name, pain: log.has_pain, date, muscle: log.exercises?.muscle_group ?? "Sin clasificar", sets: log.strength_sets })),
    };
  });
}

export function weekSessions(plans: WeekPlan[], strength: StrengthSession[], weekStart: string): WeekSession[] {
  const weekEnd = addDays(weekStart, 7);
  const setsDone = (session: StrengthSession) => session.logs.map((log) => ({ muscle: log.muscle, sets: log.sets.filter((set) => set.completed).length }));
  const planned = plans.filter((plan) => plan.kind === "strength" && plan.scheduled_date >= weekStart && plan.scheduled_date < weekEnd);
  const ids = new Set(planned.map((plan) => plan.id));
  return [
    ...planned.map((plan) => ({
      id: plan.id, finished: plan.status === "completed" || plan.status === "skipped",
      exercises: exercisesOf(plan).map((item) => ({ muscle: item.exercises?.muscle_group ?? "Sin clasificar", sets: item.target_sets })),
      done: strength.filter((session) => session.plannedId === plan.id).flatMap(setsDone),
    })),
    ...strength.filter((session) => session.date >= weekStart && session.date < weekEnd && !(session.plannedId && ids.has(session.plannedId)))
      .map((session) => ({ id: session.id, finished: true, exercises: [], done: setsDone(session) })),
  ];
}

export function sessionIcon(kind: string): IconName {
  return kind === "strength" ? "barbell" : kind === "mobility" ? "mobility" : kind === "rest" ? "rest" : "run";
}

function range(min: number | null, max: number | null) {
  return min === null ? null : max !== null && max !== min ? `${formatNumber(min)}–${formatNumber(max)}` : formatNumber(min);
}

export function targetSummary(session: WeekPlan) {
  const values: string[] = [];
  const minutes = session.target_duration_minutes ?? session.workout_templates?.estimated_duration_minutes;
  if (session.target_distance_km) values.push(`${formatNumber(session.target_distance_km)} km`);
  if (minutes) values.push(`${minutes} min`);
  if (session.target_pace_min_seconds) values.push(`${formatPace(session.target_pace_min_seconds).replace(" /km", "")}–${formatPace(session.target_pace_max_seconds)}`);
  return values.join(" · ");
}

export function resultSummary(session: WeekPlan) {
  const cardio = session.cardio_sessions[0];
  const minutes = session.strength_sessions.find((item) => item.status === "completed")?.duration_minutes;
  if (cardio) return cardio.distance_km ? `${formatNumber(cardio.distance_km)} km` : `${Math.round(cardio.duration_seconds / 60)} min`;
  return minutes ? `${minutes} min` : "";
}

export function rpeRange(session: WeekPlan) {
  return range(session.target_rpe_min, session.target_rpe_max);
}
