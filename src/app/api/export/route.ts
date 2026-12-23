import { NextResponse } from "next/server";
import { dateInTimeZone } from "@/lib/date";
import { toCsv, type ExportCell } from "@/lib/export";
import { createClient } from "@/lib/supabase/server";
import { currentUserId } from "@/lib/supabase/user";

const PAGE = 1000;
const tables = [
  "exercises", "workout_templates", "workout_template_exercises", "weekly_plans", "planned_sessions", "planned_session_exercises",
  "strength_sessions", "strength_exercise_logs", "strength_sets", "cardio_sessions", "mobility_routines", "mobility_sessions",
  "health_metrics", "body_measurements", "goals",
];

type Client = Awaited<ReturnType<typeof createClient>>;
type SetRow = {
  set_number: number; weight_kg: number | null; reps: number | null; duration_seconds: number | null; rir: number | null; is_warmup: boolean;
  strength_exercise_logs: { feeling: number | null; has_pain: boolean; notes: string | null; position: number; exercises: { name: string; muscle_group: string } | null; strength_sessions: { name: string; started_at: string } };
};

/** Each request returns a limited number of rows, so they are read page by page. */
async function readAll(supabase: Client, table: string, userId: string, columns = "*") {
  const rows: unknown[] = [];
  while (true) {
    const { data, error } = await supabase.from(table).select(columns).eq("user_id", userId).order("id").range(rows.length, rows.length + PAGE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

async function strengthCsv(supabase: Client, userId: string) {
  const sets = await readAll(supabase, "strength_sets", userId, "id,set_number,weight_kg,reps,duration_seconds,rir,is_warmup,completed,strength_exercise_logs!inner(feeling,has_pain,notes,position,exercises(name,muscle_group),strength_sessions!inner(name,started_at))") as Array<SetRow & { completed: boolean }>;
  const rows = sets.filter((set) => set.completed).sort((a, b) => {
    const [first, second] = [a.strength_exercise_logs, b.strength_exercise_logs];
    return first.strength_sessions.started_at.localeCompare(second.strength_sessions.started_at) || first.position - second.position || a.set_number - b.set_number;
  }).map((set): ExportCell[] => {
    const log = set.strength_exercise_logs;
    return [dateInTimeZone(new Date(log.strength_sessions.started_at)), log.strength_sessions.name, log.exercises?.name, log.exercises?.muscle_group, set.set_number, set.is_warmup, set.weight_kg, set.reps, set.duration_seconds, set.rir, log.feeling, log.has_pain, log.notes];
  });
  return toCsv([["Fecha", "Sesión", "Ejercicio", "Músculo", "Serie", "Calentamiento", "Peso (kg)", "Repeticiones", "Segundos", "RIR", "Sensaciones", "Molestias", "Notas"], ...rows]);
}

export async function GET(request: Request) {
  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const csv = new URL(request.url).searchParams.get("format") === "csv";
  const today = dateInTimeZone(new Date());
  try {
    const body = csv ? await strengthCsv(supabase, userId)
      : JSON.stringify({ exported_at: new Date().toISOString(), ...Object.fromEntries(await Promise.all(tables.map(async (table) => [table, await readAll(supabase, table, userId)]))) }, null, 2);
    return new Response(body, { headers: {
      "content-type": csv ? "text/csv; charset=utf-8" : "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="hybridos-${csv ? "series" : "todo"}-${today}.${csv ? "csv" : "json"}"`,
      "cache-control": "no-store",
    } });
  } catch (error) {
    console.error("[export] failed", { userId, message: error instanceof Error ? error.message : "unknown" });
    return NextResponse.json({ error: "Export failed" }, { status: 500 });
  }
}
