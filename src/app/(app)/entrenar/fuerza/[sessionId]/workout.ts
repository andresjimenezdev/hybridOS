import type { ExerciseRecord } from "@/lib/training";

export type WorkoutSet = {
  id: string; set_number: number; weight_kg: number | null; reps: number | null; duration_seconds: number | null; rir: number | null;
  completed: boolean; is_warmup: boolean;
  /** Created on this phone: the first save has to insert it. */
  added?: boolean;
};
export type WorkoutExercise = {
  id: string; exercise_id: string; name: string; muscle: string; equipment: string | null; position: number; target_sets: number | null;
  target_reps_min: number | null; target_reps_max: number | null; target_rir: number | null;
  target_duration_min_seconds: number | null; target_duration_max_seconds: number | null;
  target_rir_min: number | null; target_rir_max: number | null;
  rest_seconds: number | null; feeling: number | null; has_pain: boolean; notes: string | null;
  completed: boolean; sets: WorkoutSet[]; previous: Array<Omit<WorkoutSet, "id" | "rir" | "is_warmup">>; increase: number | null;
  advice: string | null; record: ExerciseRecord | null;
  /** Sets deleted here that the server may still have. */
  removed?: string[];
};
export type ExerciseOption = { id: string; name: string; muscle_group: string; equipment: string };

/** Warm-ups come first, whatever number they were given. */
export function sortSets(sets: WorkoutSet[]) {
  return sets.toSorted((a, b) => Number(b.is_warmup) - Number(a.is_warmup) || a.set_number - b.set_number);
}
