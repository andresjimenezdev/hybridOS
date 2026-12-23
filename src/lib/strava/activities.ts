import { averagePaceSeconds } from "@/lib/cardio";
import { dateInTimeZone } from "@/lib/date";

export type StravaActivity = {
  id: number; sport_type?: string; type?: string; start_date: string; distance: number; moving_time: number;
  average_heartrate?: number | null; max_heartrate?: number | null; workout_type?: number | null;
};
export type StravaRun = {
  external_id: string; kind: "running"; workout_type: "long_run" | null; performed_at: string; duration_seconds: number; distance_km: number | null;
  average_pace_seconds: number | null; average_heart_rate: number | null; max_heart_rate: number | null; strava_url: string;
};
export type ManualRun = { id: string; performed_at: string; duration_seconds: number; distance_km: number | null; strava_url: string | null };
export type PlannedRun = { id: string; scheduled_date: string; target_distance_km: number | null };

const RUNS = new Set(["Run", "TrailRun", "VirtualRun"]);
const LONG_RUN = 2;
const SAME_RUN = 0.15;

export function toRun(activity: StravaActivity): StravaRun | null {
  if (!RUNS.has(activity.sport_type ?? activity.type ?? "")) return null;
  const seconds = Math.round(activity.moving_time);
  if (!(seconds > 0)) return null;
  const km = Math.round(activity.distance / 10) / 100;
  const distance = km > 0 ? km : null;
  const average = activity.average_heartrate ? Math.round(activity.average_heartrate) : null;
  const max = activity.max_heartrate ? Math.round(activity.max_heartrate) : null;
  return {
    external_id: String(activity.id), kind: "running", workout_type: activity.workout_type === LONG_RUN ? "long_run" : null,
    performed_at: new Date(activity.start_date).toISOString(), duration_seconds: seconds, distance_km: distance,
    average_pace_seconds: averagePaceSeconds(seconds, distance), average_heart_rate: average,
    max_heart_rate: max !== null && average !== null ? Math.max(max, average) : max,
    strava_url: `https://www.strava.com/activities/${activity.id}`,
  };
}

const dayOf = (instant: string) => dateInTimeZone(new Date(instant));
const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(a, b) * SAME_RUN;

/** Leaves out the runs already written by hand, which keep the person's own notes. Each entry hides one run at most. */
export function withoutManual(runs: StravaRun[], manual: ManualRun[]) {
  const free = [...manual];
  const take = (matches: (entry: ManualRun) => boolean) => {
    const index = free.findIndex(matches);
    if (index < 0) return false;
    free.splice(index, 1);
    return true;
  };
  const linked = (run: StravaRun, entry: ManualRun) => entry.strava_url?.match(/activities\/(\d+)/)?.[1] === run.external_id;
  // Exact links first, so that a similar run of the same day cannot use them up.
  return runs.filter((run) => !take((entry) => linked(run, entry)))
    .filter((run) => !take((entry) => !/activities\/\d+/.test(entry.strava_url ?? "") && dayOf(entry.performed_at) === dayOf(run.performed_at)
      && (entry.distance_km && run.distance_km ? close(entry.distance_km, run.distance_km) : close(entry.duration_seconds, run.duration_seconds))));
}

/** Pairs each run with a planned one of the same day, the most similar in distance first. */
export function matchPlanned(runs: StravaRun[], planned: PlannedRun[]) {
  const matches = new Map<string, string>();
  const free = new Set(planned.map((plan) => plan.id));
  const pairs = runs.flatMap((run) => planned.filter((plan) => plan.scheduled_date === dayOf(run.performed_at))
    .map((plan) => ({ run: run.external_id, plan: plan.id, gap: plan.target_distance_km && run.distance_km ? Math.abs(plan.target_distance_km - run.distance_km) : Infinity })));
  for (const { run, plan } of pairs.sort((a, b) => a.gap === b.gap ? 0 : a.gap - b.gap)) {
    if (matches.has(run) || !free.has(plan)) continue;
    matches.set(run, plan);
    free.delete(plan);
  }
  return matches;
}
