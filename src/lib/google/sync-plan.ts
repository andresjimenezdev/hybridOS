import { groupPlanRows, normalizeExternalKey, parsePlanRows, planUpdateDecision, resolveExerciseReference, type PlanRow } from "./contracts";
import { buildPlanStatusRows, parseErrorStatus, sessionStatusBase, type PlanStatusEntry, type PlanStatusResult } from "./plan-status";
import { ensureSheetTabs, readSheet, replaceSheetTables } from "./sheets";
import { addDays, isoWeekStart } from "@/lib/date";
import { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Exercise = { id: string; name: string; external_key: string | null };

const sessionTypeMap: Record<string, string> = {
  strength: "strength", running: "running", cycling: "cycling_outdoor", cycling_outdoor: "cycling_outdoor",
  cardio: "other", mobility: "mobility", rest: "rest",
};

function newestUpdate(rows: PlanRow[]) {
  return rows.map((row) => row.updatedAt).filter((value): value is string => Boolean(value)).sort().at(-1) ?? null;
}

function databaseError(prefix: string, error: { message?: string } | null) {
  return new Error(`${prefix}${error?.message ? `: ${error.message}` : "."}`);
}

async function ensureWeeklyPlan(supabase: Supabase, userId: string, date: string, suppliedWeek: string) {
  const weekStart = /^\d{4}-\d{2}-\d{2}$/.test(suppliedWeek) ? suppliedWeek : isoWeekStart(date);
  const { data, error } = await supabase.from("weekly_plans")
    .upsert({ user_id: userId, week_start: weekStart }, { onConflict: "user_id,week_start" }).select("id").single();
  if (error || !data) throw databaseError("Could not prepare weekly plan", error);
  return data.id as string;
}

async function findOrCreateTemplate(supabase: Supabase, userId: string, row: PlanRow) {
  const templateKey = `template_${normalizeExternalKey(row.sessionName)}`;
  const { data: byName, error: nameError } = await supabase.from("workout_templates").select("id,external_key")
    .eq("user_id", userId).eq("name", row.sessionName).maybeSingle();
  if (nameError) throw databaseError("Could not resolve workout template", nameError);
  if (byName) {
    const { error } = await supabase.from("workout_templates").update({
      external_key: byName.external_key ?? templateKey,
      external_source: "google_ai_plan", is_active: true,
      estimated_duration_minutes: row.durationTargetSeconds ? Math.ceil(row.durationTargetSeconds / 60) : 65,
    }).eq("id", byName.id).eq("user_id", userId);
    if (error) throw databaseError("Could not update workout template", error);
    return byName.id as string;
  }
  const { data, error } = await supabase.from("workout_templates").insert({
    user_id: userId, name: row.sessionName, external_key: templateKey, external_source: "google_ai_plan",
    estimated_duration_minutes: row.durationTargetSeconds ? Math.ceil(row.durationTargetSeconds / 60) : 65,
  }).select("id").single();
  if (error || !data) throw databaseError("Could not create workout template", error);
  return data.id as string;
}

function prescribedExerciseValues(row: PlanRow, index: number) {
  return {
    exercise_id: "",
    position: row.exerciseOrder ?? index + 1,
    target_sets: row.setsTarget ?? 1,
    target_reps_min: row.repsTarget.min,
    target_reps_max: row.repsTarget.max,
    target_duration_min_seconds: row.durationTarget.min,
    target_duration_max_seconds: row.durationTarget.max,
    target_rir_min: row.rirTarget.min,
    target_rir_max: row.rirTarget.max,
    rest_seconds: row.restSeconds,
    notes: row.notes || null,
  };
}

async function replaceStrengthPrescription(
  supabase: Supabase, userId: string, plannedId: string, templateId: string,
  resolved: Array<{ row: PlanRow; exercise: Exercise }>,
) {
  const templateRows = resolved.map(({ row, exercise }, index) => ({
    ...prescribedExerciseValues(row, index), target_rir: row.rirTarget.max,
    user_id: userId, workout_template_id: templateId, exercise_id: exercise.id,
  }));
  const plannedRows = resolved.map(({ row, exercise }, index) => ({
    ...prescribedExerciseValues(row, index), user_id: userId, planned_session_id: plannedId, exercise_id: exercise.id,
  }));
  const [{ error: templateDelete }, { error: plannedDelete }] = await Promise.all([
    supabase.from("workout_template_exercises").delete().eq("workout_template_id", templateId).eq("user_id", userId),
    supabase.from("planned_session_exercises").delete().eq("planned_session_id", plannedId).eq("user_id", userId),
  ]);
  if (templateDelete || plannedDelete) throw databaseError("Could not replace strength prescription", templateDelete ?? plannedDelete);
  const [{ error: templateInsert }, { error: plannedInsert }] = await Promise.all([
    supabase.from("workout_template_exercises").insert(templateRows),
    supabase.from("planned_session_exercises").insert(plannedRows),
  ]);
  if (templateInsert || plannedInsert) throw databaseError("Could not save strength prescription", templateInsert ?? plannedInsert);
}

async function reconcileLegacyResult(supabase: Supabase, userId: string, plannedId: string, row: PlanRow, kind: string) {
  const from = `${row.date}T00:00:00Z`;
  const until = `${addDays(row.date, 1)}T00:00:00Z`;
  if (kind === "strength") {
    const { data, error } = await supabase.from("strength_sessions").select("id").eq("user_id", userId)
      .is("planned_session_id", null).eq("status", "completed").eq("name", row.sessionName)
      .gte("started_at", from).lt("started_at", until).limit(2);
    if (error) throw databaseError("Could not reconcile strength history", error);
    if (data?.length === 1) {
      const { error: linkError } = await supabase.from("strength_sessions").update({ planned_session_id: plannedId })
        .eq("id", data[0]!.id).eq("user_id", userId);
      if (linkError) throw databaseError("Could not link strength history", linkError);
      await supabase.from("planned_sessions").update({ status: "completed", completed_at: from })
        .eq("id", plannedId).eq("user_id", userId);
    }
  } else if (["running", "cycling_outdoor", "stationary_bike", "treadmill", "stair_machine", "walking", "other"].includes(kind)) {
    const { data, error } = await supabase.from("cardio_sessions").select("id,performed_at").eq("user_id", userId)
      .is("planned_session_id", null).eq("kind", kind).gte("performed_at", from).lt("performed_at", until).limit(2);
    if (error) throw databaseError("Could not reconcile cardio history", error);
    if (data?.length === 1) {
      const { error: linkError } = await supabase.from("cardio_sessions").update({ planned_session_id: plannedId })
        .eq("id", data[0]!.id).eq("user_id", userId);
      if (linkError) throw databaseError("Could not link cardio history", linkError);
      await supabase.from("planned_sessions").update({ status: "completed", completed_at: data[0]!.performed_at })
        .eq("id", plannedId).eq("user_id", userId);
    }
  }
}

export const PLAN_STATUS_SHEET = "AI_PLAN_STATUS";

type SessionOutcome = {
  state: "updated" | "unchanged" | "review" | "update_available" | "rejected";
  result: PlanStatusResult;
  hybridosStatus: string | null;
  message: string;
};

async function upsertImportedSession(supabase: Supabase, userId: string, rows: PlanRow[], exercises: Exercise[]): Promise<SessionOutcome> {
  const head = rows[0]!;
  const kind = sessionTypeMap[head.sessionType];
  if (!kind) {
    return {
      state: "rejected", result: "rejected", hybridosStatus: null,
      message: `session_type no soportado: ${head.sessionType}. Valores válidos: ${Object.keys(sessionTypeMap).join(", ")}.`,
    };
  }
  const sourceUpdatedAt = newestUpdate(rows);
  const { data: existing, error: existingError } = await supabase.from("planned_sessions")
    .select("id,status,source_updated_at,import_status,workout_template_id,strength_sessions(status)")
    .eq("user_id", userId).eq("source", "google_ai_plan").eq("session_key", head.sessionKey).maybeSingle();
  if (existingError) throw databaseError("Could not read imported session", existingError);
  const active = Array.isArray(existing?.strength_sessions)
    ? existing.strength_sessions.some((session: { status: string }) => session.status === "in_progress")
    : false;
  const decision = planUpdateDecision({
    status: existing?.status ?? null, active, importStatus: existing?.import_status ?? null,
    existingUpdatedAt: existing?.source_updated_at ?? null, incomingUpdatedAt: sourceUpdatedAt,
  });
  if (decision === "immutable") {
    return {
      state: "unchanged", result: "locked", hybridosStatus: existing?.status ?? "completed",
      message: "Sesión ya completada en HybridOS; el histórico no se modifica. Para entrenar de nuevo, usa una session_key nueva.",
    };
  }
  if (decision === "unchanged") {
    return {
      state: "unchanged", result: "unchanged", hybridosStatus: existing?.status ?? null,
      message: "Sin cambios: updated_at no es posterior a la versión ya importada. Si modificas la sesión, actualiza updated_at.",
    };
  }
  if (decision === "conflict" && existing) {
    const { error } = await supabase.from("planned_sessions").update({
      import_status: "update_available", pending_plan_update: rows, source_updated_at: sourceUpdatedAt,
      review_message: "Hay una actualización disponible para este entrenamiento.",
    }).eq("id", existing.id).eq("user_id", userId);
    if (error) throw databaseError("Could not stage plan update", error);
    return {
      state: "update_available", result: "update_pending", hybridosStatus: existing.status ?? "in_progress",
      message: "Entrenamiento en curso: el cambio queda pendiente hasta que el usuario lo acepte o rechace en HybridOS.",
    };
  }

  const requestedStatus = ["cancelled", "skipped"].includes(head.status) ? head.status : "planned";
  let templateId: string | null = null;
  let reviewMessage: string | null = null;
  let resolved: Array<{ row: PlanRow; exercise: Exercise }> = [];
  if (kind === "strength") {
    const exerciseRows = rows.filter((row) => row.exerciseName || row.exerciseKey)
      .sort((a, b) => (a.exerciseOrder ?? 999) - (b.exerciseOrder ?? 999));
    const candidates = exerciseRows.map((row) => ({ row, exercise: resolveExerciseReference(row, exercises) }));
    const unresolved = candidates.filter((item) => !item.exercise);
    if (unresolved.length) {
      reviewMessage = `Revisar ejercicios: ${unresolved.map((item) => item.row.exerciseKey || item.row.exerciseName || `fila ${item.row.sheetRow ?? "?"}`).join(", ")}`;
    } else {
      resolved = candidates as Array<{ row: PlanRow; exercise: Exercise }>;
      for (const item of resolved) {
        if (item.row.exerciseKey && !item.exercise.external_key) {
          const { error } = await supabase.from("exercises").update({ external_key: item.row.exerciseKey, external_source: "google_ai_plan" })
            .eq("id", item.exercise.id).eq("user_id", userId);
          if (error) throw databaseError("Could not assign exercise_key", error);
          item.exercise.external_key = item.row.exerciseKey;
        }
      }
      templateId = await findOrCreateTemplate(supabase, userId, head);
    }
  }

  const weeklyPlanId = await ensureWeeklyPlan(supabase, userId, head.date, head.weekStart);
  const values = {
    user_id: userId, weekly_plan_id: weeklyPlanId, workout_template_id: templateId, kind,
    title: head.sessionName, scheduled_date: head.date, status: requestedStatus,
    target_duration_minutes: head.durationTargetSeconds ? Math.ceil(head.durationTargetSeconds / 60) : null,
    target_distance_km: head.distanceTargetKm, target_pace_min_seconds: head.paceMinSecondsKm,
    target_pace_max_seconds: head.paceMaxSecondsKm, target_rpe_min: head.rpeTarget.min,
    target_rpe_max: head.rpeTarget.max, target_talk_test: head.talkTestTarget || null,
    notes: head.notes || null, external_plan_id: head.planId || null, session_key: head.sessionKey,
    source: "google_ai_plan", source_updated_at: sourceUpdatedAt,
    import_status: reviewMessage ? "needs_review" : "ready", review_message: reviewMessage,
    pending_plan_update: null,
  };
  let plannedId: string;
  if (existing) {
    const { data, error } = await supabase.from("planned_sessions").update(values).eq("id", existing.id).eq("user_id", userId).select("id").single();
    if (error || !data) throw databaseError("Could not update imported session", error);
    plannedId = data.id;
  } else {
    const { data, error } = await supabase.from("planned_sessions").insert(values).select("id").single();
    if (error || !data) throw databaseError("Could not create imported session", error);
    plannedId = data.id;
  }
  if (kind === "strength" && templateId && resolved.length) {
    await replaceStrengthPrescription(supabase, userId, plannedId, templateId, resolved);
  }
  if (requestedStatus === "planned") await reconcileLegacyResult(supabase, userId, plannedId, head, kind);
  if (reviewMessage) {
    return {
      state: "review", result: "needs_review", hybridosStatus: requestedStatus,
      message: `${reviewMessage}. No coinciden con ningún exercise_key ni con un único nombre de la biblioteca; no se crean ejercicios automáticamente. Corrige exercise_key/exercise_name o pide al usuario que cree o asigne el ejercicio.`,
    };
  }
  return { state: "updated", result: "imported", hybridosStatus: requestedStatus, message: "Importada correctamente." };
}

async function publishPlanStatus(entries: PlanStatusEntry[]) {
  await ensureSheetTabs([PLAN_STATUS_SHEET]);
  await replaceSheetTables([{ sheet: PLAN_STATUS_SHEET, rows: buildPlanStatusRows(entries, new Date().toISOString()) }]);
}

export async function syncPlanFromGoogle(supabase: Supabase, userId: string, publishStatus: typeof publishPlanStatus = publishPlanStatus) {
  const raw = await readSheet("'AI_PLAN'!A1:V500");
  const parsed = parsePlanRows(raw);
  const statusEntries: PlanStatusEntry[] = parsed.rowErrors.map(parseErrorStatus);
  const summary = { updated: 0, unchanged: 0, needsReview: 0, updatesAvailable: 0, rejected: parsed.rowErrors.length, errors: [...parsed.errors] };

  if (!(parsed.errors.length && parsed.rows.length === 0)) {
    const { error: bootstrapError } = await supabase.rpc("bootstrap_strength_defaults");
    if (bootstrapError) throw databaseError("Could not prepare exercise library", bootstrapError);
    const grouped = groupPlanRows(parsed.rows);
    const { data: exerciseData, error } = await supabase.from("exercises").select("id,name,external_key").eq("user_id", userId);
    if (error) throw databaseError("Could not load exercise library", error);
    const exercises = (exerciseData ?? []) as Exercise[];
    for (const rows of grouped.values()) {
      const base = { ...sessionStatusBase(rows), sourceUpdatedAt: newestUpdate(rows) };
      try {
        const result = await upsertImportedSession(supabase, userId, rows, exercises);
        if (result.state === "updated") summary.updated += 1;
        if (result.state === "unchanged") summary.unchanged += 1;
        if (result.state === "review") summary.needsReview += 1;
        if (result.state === "update_available") summary.updatesAvailable += 1;
        if (result.state === "rejected") summary.rejected += 1;
        statusEntries.push({ ...base, result: result.result, hybridosStatus: result.hybridosStatus, message: result.message });
      } catch (syncError) {
        const message = syncError instanceof Error ? syncError.message : "Unknown plan import error.";
        summary.errors.push(message);
        statusEntries.push({
          ...base, result: "error", hybridosStatus: null,
          message: `No se pudo guardar en HybridOS (${message.slice(0, 200)}). Se reintentará en la próxima sincronización.`,
        });
      }
    }
  }

  // Google failure here must never undo what was already saved in Supabase.
  try {
    await publishStatus(statusEntries);
  } catch (statusError) {
    summary.errors.push(`No se pudo escribir ${PLAN_STATUS_SHEET}: ${statusError instanceof Error ? statusError.message : "error desconocido"}`);
  }
  return summary;
}
