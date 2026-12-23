import { dateInTimeZone } from "@/lib/date";
import type { createAdminClient } from "@/lib/supabase/admin";
import { matchPlanned, toRun, withoutManual, type ManualRun, type PlannedRun, type StravaRun } from "./activities";
import { listActivities, refreshTokens, revoke, StravaRevoked } from "./client";

type Admin = ReturnType<typeof createAdminClient>;
type Connection = {
  user_id: string; access_token: string; refresh_token: string; expires_at: string; import_since: string; synced_at: string | null; refreshed_at: string | null;
};
type StoredRun = StravaRun & { id: string; planned_session_id: string | null };

const DAY_MS = 86_400_000;
const RECENT_DAYS = 14;
const MIN_INTERVAL_MS = 2 * 60_000;
/** Strava allows seven days without checking its data again; the daily task runs with room to spare. */
export const REFRESH_AFTER_DAYS = 4;
const runFields = "external_id,kind,workout_type,performed_at,duration_seconds,distance_km,average_pace_seconds,average_heart_rate,max_heart_rate,strava_url";

function check<T>({ data, error }: { data: T; error: { message: string } | null }, what: string) {
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
}

async function accessToken(admin: Admin, connection: Connection) {
  if (Date.parse(connection.expires_at) > Date.now() + 5 * 60_000) return connection.access_token;
  const tokens = await refreshTokens(connection.refresh_token);
  check(await admin.from("strava_connections").update({
    access_token: tokens.access_token, refresh_token: tokens.refresh_token, expires_at: new Date(tokens.expires_at * 1000).toISOString(),
  }).eq("user_id", connection.user_id), "Could not store the Strava tokens");
  return tokens.access_token;
}

function sameRun(stored: StoredRun, run: StravaRun) {
  return (Object.keys(run) as Array<keyof StravaRun>).every((key) => key === "performed_at"
    ? Date.parse(stored.performed_at) === Date.parse(run.performed_at) : stored[key] === run[key]);
}

async function removeRun(admin: Admin, userId: string, run: StoredRun) {
  check(await admin.from("cardio_sessions").delete().eq("id", run.id).eq("user_id", userId), "Could not delete a run");
  if (!run.planned_session_id) return;
  const { count } = await admin.from("cardio_sessions").select("id", { count: "exact", head: true }).eq("planned_session_id", run.planned_session_id);
  if (count === 0) await admin.from("planned_sessions").update({ status: "planned", completed_at: null }).eq("id", run.planned_session_id).eq("user_id", userId).eq("status", "completed");
}

async function importRuns(admin: Admin, userId: string, since: Date, listed: StravaRun[]) {
  const from = since.toISOString();
  const [stored, manual] = await Promise.all([
    admin.from("cardio_sessions").select(`id,planned_session_id,${runFields}`).eq("user_id", userId).eq("external_source", "strava").gte("performed_at", from)
      .then((result) => (check(result, "Could not read the imported runs") ?? []) as unknown as StoredRun[]),
    // A day earlier: entries written by hand have no real time.
    admin.from("cardio_sessions").select("id,performed_at,duration_seconds,distance_km,strava_url").eq("user_id", userId).in("kind", ["running", "treadmill"])
      .or("external_source.is.null,external_source.neq.strava").gte("performed_at", new Date(since.getTime() - DAY_MS).toISOString())
      .then((result) => (check(result, "Could not read the runs") ?? []) as ManualRun[]),
  ]);
  const runs = withoutManual(listed, manual);
  const wanted = new Set(runs.map((run) => run.external_id));
  const byId = new Map(stored.map((run) => [run.external_id, run]));
  const added = runs.filter((run) => !byId.has(run.external_id));
  const gone = stored.filter((run) => !wanted.has(run.external_id));
  const edited = runs.filter((run) => byId.has(run.external_id) && !sameRun(byId.get(run.external_id)!, run));

  for (const run of gone) await removeRun(admin, userId, run);
  for (const run of edited) check(await admin.from("cardio_sessions").update(run).eq("id", byId.get(run.external_id)!.id), "Could not update a run");
  if (added.length) {
    const days = added.map((run) => dateInTimeZone(new Date(run.performed_at))).sort();
    const planned = (check(await admin.from("planned_sessions").select("id,scheduled_date,target_distance_km").eq("user_id", userId)
      .in("kind", ["running", "treadmill"]).eq("status", "planned").gte("scheduled_date", days[0]).lte("scheduled_date", days.at(-1)!), "Could not read the plan") ?? []) as PlannedRun[];
    const matches = matchPlanned(added, planned);
    for (const run of added) {
      const plannedId = matches.get(run.external_id) ?? null;
      const { error } = await admin.from("cardio_sessions").insert({ ...run, user_id: userId, external_source: "strava", planned_session_id: plannedId });
      // Another device importing at the same time got there first.
      if (error?.code === "23505") continue;
      if (error) throw new Error(`Could not save a run: ${error.message}`);
      if (plannedId) await admin.from("planned_sessions").update({ status: "completed", completed_at: run.performed_at }).eq("id", plannedId).eq("user_id", userId).eq("status", "planned");
    }
  }
  return { added: added.length, changed: added.length + gone.length + edited.length };
}

/** Removes the connection and every run that came through it. Planned sessions already done stay done. */
async function forget(admin: Admin, userId: string) {
  check(await admin.from("cardio_sessions").delete().eq("user_id", userId).eq("external_source", "strava"), "Could not delete the Strava runs");
  check(await admin.from("strava_connections").delete().eq("user_id", userId), "Could not delete the Strava connection");
}

export async function syncStrava(admin: Admin, userId: string, { manual = false } = {}) {
  const connection = check(await admin.from("strava_connections").select("user_id,access_token,refresh_token,expires_at,import_since,synced_at,refreshed_at")
    .eq("user_id", userId).maybeSingle(), "Could not read the Strava connection") as Connection | null;
  if (!connection) return { connected: false, added: 0, changed: 0 };
  const now = Date.now();
  if (!manual && connection.synced_at && now - Date.parse(connection.synced_at) < MIN_INTERVAL_MS) return { connected: true, added: 0, changed: 0 };
  // The recent weeks catch new, edited and deleted runs; everything is checked again every few days.
  const full = !connection.refreshed_at || now - Date.parse(connection.refreshed_at) > REFRESH_AFTER_DAYS * DAY_MS;
  const start = Date.parse(connection.import_since);
  const since = new Date(full ? start : Math.max(start, now - RECENT_DAYS * DAY_MS));
  try {
    const activities = await listActivities(await accessToken(admin, connection), since);
    const result = await importRuns(admin, userId, since, activities.map(toRun).filter((run) => run !== null));
    const at = new Date(now).toISOString();
    check(await admin.from("strava_connections").update({ synced_at: at, last_error: null, ...(full ? { refreshed_at: at } : {}) }).eq("user_id", userId), "Could not update the Strava connection");
    return { connected: true, ...result };
  } catch (error) {
    if (error instanceof StravaRevoked) {
      await forget(admin, userId);
      return { connected: false, added: 0, changed: 1 };
    }
    const message = error instanceof Error ? error.message : "Strava sync failed";
    console.error("[strava/sync] failed", { userId, message });
    await admin.from("strava_connections").update({ last_error: message.slice(0, 500) }).eq("user_id", userId);
    throw error;
  }
}

export async function disconnectStrava(admin: Admin, userId: string) {
  const { data } = await admin.from("strava_connections").select("refresh_token").eq("user_id", userId).maybeSingle();
  if (!data) return;
  // Leaving always works here, even when Strava does not answer.
  await revoke(data.refresh_token).catch((error: unknown) => console.error("[strava/disconnect] revoke failed", { userId, message: error instanceof Error ? error.message : "unknown" }));
  await forget(admin, userId);
}
