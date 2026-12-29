import type { createClient } from "@/lib/supabase/server";
import { normalizeExternalKey, resolveExerciseReference, type ExerciseReference, type PlanRow } from "./contracts";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** The first match wins, so the specific movements go before the general ones. */
const movements: Array<[RegExp, string, string]> = [
  [/abduct|abduccion/, "Glúteo", "Abducción de cadera"],
  [/adduct|aduccion|aductor|copenhag/, "Pierna", "Aducción de cadera"],
  [/calf|calves|gemelo|pantorrilla|soleo|plantar/, "Pantorrilla", "Flexión plantar"],
  [/hip_thrust|glute|puente|patada_de_g|kickback_g|pull_through/, "Glúteo", "Extensión de cadera"],
  [/leg_curl|curl_femoral|femoral|hamstring|nordic|isquio/, "Femoral", "Flexión de rodilla"],
  [/rdl|romanian|rumano|good_morning|buenos_dias|deadlift|peso_muerto|swing/, "Femoral", "Bisagra de cadera"],
  [/back_extension|hiperextension|hyperextension|lumbar/, "Lumbar", "Extensión de tronco"],
  [/leg_raise|knee_raise|elevacion(es)?_de_(piernas|rodillas)|plank|plancha|crunch|abdom|sit_up|dead_bug|bird_dog|hollow|pallof|woodchop|russian|rueda|ab_wheel|rollout|core|carry|paseo/, "Core", "Estabilidad del tronco"],
  [/squat|sentadilla|leg_press|prensa|leg_extension|extension(es)?_de_(cuadriceps|pierna)|cuadricep|quad|lunge|zancada|step_up|split|bulgar|hack|wall_sit/, "Pierna", "Dominante de rodilla"],
  [/reverse_pec|rear_delt|reverse_fly|posterior|face_pull|pull_apart|pajaro/, "Hombro", "Apertura posterior"],
  [/lateral_raise|front_raise|elevacion(es)?_(lateral|frontal)|shoulder|overhead_press|military|militar|hombro|arnold|ohp/, "Hombro", "Empuje o elevación"],
  [/tricep|pushdown|skull|press_frances/, "Tríceps", "Extensión de codo"],
  [/bicep|curl/, "Bíceps", "Flexión de codo"],
  [/pulldown|pull_up|pullup|chin_up|dominada|jalon|pullover/, "Espalda", "Tirón vertical"],
  [/row|remo|shrug|encogimiento|espalda/, "Espalda", "Tirón horizontal"],
  [/bench|chest|pec|pecho|fly|apertura|push_up|flexion(es)?$|dips?|fondos|press/, "Pecho", "Empuje horizontal"],
];
const equipments: Array<[RegExp, string]> = [
  [/(^|_)(db|dumbbells?|mancuernas?)(_|$)|goblet/, "Mancuernas"],
  [/(^|_)(kb|kettlebell|pesa_rusa)(_|$)/, "Kettlebell"],
  [/cable|polea|pulldown|pushdown|pallof|face_pull/, "Cable"],
  [/(^|_)(bands?|banda|goma)(_|$)/, "Banda elástica"],
  [/machine|maquina|leg_press|leg_curl|leg_extension|prensa|pec_deck|hip_(abduction|adduction)|abduccion|aduccion|smith/, "Máquina"],
  [/barbell|(^|_)(bb|barra)(_|$)/, "Barra"],
  [/plank|plancha|push_up|pull_up|chin_up|dominada|crunch|dead_bug|bird_dog|bodyweight|peso_corporal/, "Peso corporal"],
];

/** A best guess for the library, which the person can correct in Ejercicios. */
export function describeExercise(row: { exerciseKey: string; exerciseName: string }) {
  const words = [row.exerciseKey, normalizeExternalKey(row.exerciseName)].filter(Boolean);
  const find = <T extends [RegExp, ...string[]]>(rules: T[]) => words.map((word) => rules.find(([pattern]) => pattern.test(word))).find(Boolean);
  const movement = find(movements);
  const fallback = row.exerciseKey.replace(/_/g, " ");
  return {
    name: (row.exerciseName.trim() || fallback.charAt(0).toUpperCase() + fallback.slice(1)).slice(0, 120),
    muscle_group: movement?.[1] ?? "Sin clasificar",
    movement_pattern: movement?.[2] ?? "Sin clasificar",
    equipment: find(equipments)?.[1] ?? "Sin especificar",
  };
}

/**
 * Finds the exercise of each row and creates the ones the library lacks: a new
 * exercise in the plan must never leave a session empty. New ones join `exercises`.
 */
export async function resolveOrCreateExercises<T extends ExerciseReference>(supabase: Supabase, userId: string, rows: PlanRow[], exercises: T[]) {
  const created: string[] = [];
  const resolved: Array<{ row: PlanRow; exercise: ExerciseReference }> = [];
  for (const row of rows) {
    let exercise: ExerciseReference | null = resolveExerciseReference(row, exercises);
    if (!exercise) {
      const { data, error } = await supabase.from("exercises").insert({
        ...describeExercise(row), user_id: userId, external_key: row.exerciseKey || null, external_source: "google_ai_plan",
      }).select("id,name,external_key").single();
      if (data) {
        exercise = data as ExerciseReference;
        created.push(exercise.name);
      } else {
        // Another device may have created it a moment ago.
        const { data: current } = await supabase.from("exercises").select("id,name,external_key").eq("user_id", userId);
        exercise = resolveExerciseReference(row, (current ?? []) as ExerciseReference[]);
        if (!exercise) throw new Error(`Could not create the exercise ${row.exerciseKey || row.exerciseName}: ${error?.message ?? "unknown"}`);
      }
      exercises.push(exercise as T);
    }
    resolved.push({ row, exercise });
  }
  return { resolved, created };
}
