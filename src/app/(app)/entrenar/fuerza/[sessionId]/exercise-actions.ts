"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { currentUserId } from "@/lib/supabase/user";

export type NewExercise = { name: string; muscle: string; equipment: string };
export type ExerciseChange =
  | { type: "swap"; logId: string; exercise: string | NewExercise }
  | { type: "add"; exercise: string | NewExercise }
  | { type: "remove"; logId: string };
type Result = { logId: string | null } | { error: string };

/** Errors come back as text: in production a thrown message never reaches the phone. */
export async function changeExercise(sessionId: string, change: ExerciseChange): Promise<Result> {
  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) return { error: "Vuelve a entrar en la app para cambiar ejercicios." };

  let logId: string | null = null;
  if (change.type === "remove") {
    const { error } = await supabase.rpc("remove_session_exercise", { target_log_id: change.logId });
    if (error) return { error: "No se ha podido quitar el ejercicio." };
  } else {
    let exerciseId = typeof change.exercise === "string" ? change.exercise : "";
    if (typeof change.exercise !== "string") {
      const typed = change.exercise.name.trim().slice(0, 120);
      const name = typed.charAt(0).toUpperCase() + typed.slice(1);
      const muscle = change.exercise.muscle.trim().slice(0, 80);
      const equipment = change.exercise.equipment.trim().slice(0, 80);
      if (!name || !muscle || !equipment) return { error: "Faltan datos del ejercicio." };
      const { data, error } = await supabase.from("exercises")
        .insert({ user_id: userId, name, muscle_group: muscle, movement_pattern: "Otro", equipment }).select("id").single();
      if (error) return { error: error.code === "23505" ? "Ya tienes un ejercicio con ese nombre." : "No se ha podido crear el ejercicio." };
      exerciseId = data.id;
    }
    const { data, error } = change.type === "swap"
      ? await supabase.rpc("swap_session_exercise", { target_log_id: change.logId, new_exercise_id: exerciseId })
      : await supabase.rpc("add_session_exercise", { target_session_id: sessionId, new_exercise_id: exerciseId });
    if (error) return { error: error.code === "23505" ? "Ese ejercicio ya está en el entreno." : "No se ha podido cambiar el ejercicio." };
    logId = data as string;
  }
  revalidatePath(`/entrenar/fuerza/${sessionId}`);
  return { logId };
}
