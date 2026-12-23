import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { currentUserId } from "@/lib/supabase/user";

function finite(value: unknown, min: number, max: number) {
  if (value === null || value === undefined || value === "") return null;
  const numberValue = Number(value);
  return Number.isFinite(numberValue) && numberValue >= min && numberValue <= max ? numberValue : undefined;
}

type Client = Awaited<ReturnType<typeof createClient>>;

/** A set added on the phone, maybe offline: the first save creates it and repeats only update it. */
async function saveAddedSet(supabase: Client, userId: string, id: string, logId: string, wanted: number, values: Record<string, unknown>) {
  const { data: updated, error } = await supabase.from("strength_sets").update(values).eq("id", id).eq("user_id", userId).select("id");
  if (error) return NextResponse.json({ error: "Save failed" }, { status: 500 });
  if (updated.length) return NextResponse.json({ saved: true });
  const insert = (setNumber: number) => supabase.from("strength_sets")
    .insert({ ...values, id, user_id: userId, exercise_log_id: logId, set_number: setNumber });
  let { error: insertError } = await insert(wanted);
  if (insertError?.code === "23505") {
    const { data: last } = await supabase.from("strength_sets").select("set_number").eq("exercise_log_id", logId)
      .order("set_number", { ascending: false }).limit(1).maybeSingle();
    ({ error: insertError } = await insert((last?.set_number ?? 0) + 1));
  }
  // 23503: the exercise was removed meanwhile, so there is nothing left to save.
  if (insertError && insertError.code !== "23503") return NextResponse.json({ error: "Save failed" }, { status: 500 });
  return NextResponse.json({ saved: true });
}

export async function PATCH(request: Request) {
  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body: unknown = await request.json();
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  const payload = body as Record<string, unknown>;
  const id = typeof payload.id === "string" ? payload.id : "";
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  if (payload.entity === "set" && payload.removed === true) {
    const { error } = await supabase.from("strength_sets").delete().eq("id", id).eq("user_id", userId);
    if (error) return NextResponse.json({ error: "Save failed" }, { status: 500 });
    return NextResponse.json({ saved: true });
  }

  if (payload.entity === "set") {
    const weight = finite(payload.weight_kg, 0, 1000);
    const reps = finite(payload.reps, 0, 500);
    const durationSeconds = finite(payload.duration_seconds, 1, 3600);
    const rir = finite(payload.rir, 0, 10);
    if (weight === undefined || reps === undefined || durationSeconds === undefined || rir === undefined || typeof payload.completed !== "boolean") {
      return NextResponse.json({ error: "Invalid set values" }, { status: 400 });
    }
    const values = {
      weight_kg: weight, reps, duration_seconds: durationSeconds, rir, completed: payload.completed,
      // Pages opened before warm-ups existed do not send the field.
      ...(typeof payload.is_warmup === "boolean" ? { is_warmup: payload.is_warmup } : {}),
    };
    if (typeof payload.exercise_log_id === "string") {
      const setNumber = finite(payload.set_number, 1, 50);
      if (!setNumber) return NextResponse.json({ error: "Invalid set values" }, { status: 400 });
      return saveAddedSet(supabase, userId, id, payload.exercise_log_id, setNumber, values);
    }
    const { error } = await supabase.from("strength_sets").update(values).eq("id", id).eq("user_id", userId);
    if (error) return NextResponse.json({ error: "Save failed" }, { status: 500 });
    return NextResponse.json({ saved: true });
  }

  if (payload.entity === "exercise") {
    const feeling = finite(payload.feeling, 1, 10);
    if (feeling === undefined || typeof payload.has_pain !== "boolean" || typeof payload.completed !== "boolean") {
      return NextResponse.json({ error: "Invalid exercise values" }, { status: 400 });
    }
    const notes = typeof payload.notes === "string" ? payload.notes.trim().slice(0, 2000) || null : null;
    const { error } = await supabase.from("strength_exercise_logs").update({
      feeling, has_pain: payload.has_pain, notes, completed: payload.completed,
    }).eq("id", id).eq("user_id", userId);
    if (error) return NextResponse.json({ error: "Save failed" }, { status: 500 });
    return NextResponse.json({ saved: true });
  }

  return NextResponse.json({ error: "Unknown entity" }, { status: 400 });
}
