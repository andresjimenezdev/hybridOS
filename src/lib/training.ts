export type LoggedSet = { set_number: number; weight_kg: number | null; reps: number | null; completed: boolean };
export type HistoryLog = { exercise_id: string; name?: string; date: string; muscle: string; pain?: boolean; sets: LoggedSet[] };
export type Trend = "up" | "flat" | "down" | null;

/** After a longer break, last time's performance no longer justifies adding weight. */
const PROGRESSION_MAX_AGE_DAYS = 42;
const TREND_WINDOW_DAYS = 28;

function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

function doneSets(sets: LoggedSet[]) {
  return sets.filter((set) => set.completed).toSorted((a, b) => a.set_number - b.set_number);
}

function isDumbbell(equipment: string | null | undefined) {
  return /mancuerna|dumbbell/i.test(equipment ?? "");
}

export function weightStep(equipment: string | null | undefined) {
  return isDumbbell(equipment) ? 1 : 2.5;
}

/** Kilos to add when every set reached the top of the rep range last time, without pain; otherwise null. */
export function progression({ previous, targetSets, repsMax, equipment, today }: {
  previous: { date: string; pain?: boolean; sets: LoggedSet[] } | null; targetSets: number | null; repsMax: number | null; equipment?: string | null; today: string;
}) {
  if (!previous || previous.pain || !repsMax || daysBetween(previous.date, today) > PROGRESSION_MAX_AGE_DAYS) return null;
  const sets = doneSets(previous.sets);
  if (!sets.length || sets.length < (targetSets ?? 1)) return null;
  if (!sets.every((set) => (set.weight_kg ?? 0) > 0 && (set.reps ?? 0) >= repsMax)) return null;
  return isDumbbell(equipment) ? 2 : 2.5;
}

/** Values offered for a set that has not been filled in yet. */
export function suggestedSet({ previous, index, increase, repsMin }: {
  previous: LoggedSet[]; index: number; increase: number | null; repsMin: number | null;
}) {
  const sets = doneSets(previous);
  const reference = sets[index] ?? sets.at(-1);
  if (!reference) return { weight: null, reps: repsMin };
  if (increase) return { weight: Math.max(...sets.map((set) => set.weight_kg ?? 0)) + increase, reps: repsMin };
  return { weight: reference.weight_kg, reps: reference.reps ?? repsMin };
}

/** Epley estimate. Above 12 reps it stops being meaningful, so those sets are ignored. */
export function estimatedMax(sets: LoggedSet[]) {
  const values = sets.flatMap((set) => set.completed && set.weight_kg && set.reps && set.reps <= 12
    ? [set.reps === 1 ? set.weight_kg : set.weight_kg * (1 + set.reps / 30)] : []);
  return values.length ? Math.max(...values) : null;
}

/** Compares each exercise's best estimate of the last four weeks with the four before. */
export function muscleTrend(logs: HistoryLog[], muscle: string, today: string): Trend {
  const best = new Map<string, { recent?: number; earlier?: number }>();
  for (const log of logs) {
    const age = daysBetween(log.date, today);
    const max = estimatedMax(log.sets);
    if (log.muscle !== muscle || max === null || age < 0 || age >= TREND_WINDOW_DAYS * 2) continue;
    const entry = best.get(log.exercise_id) ?? {};
    const period = age < TREND_WINDOW_DAYS ? "recent" : "earlier";
    entry[period] = Math.max(entry[period] ?? 0, max);
    best.set(log.exercise_id, entry);
  }
  const changes = [...best.values()].flatMap(({ recent, earlier }) => recent && earlier ? [recent / earlier - 1] : []);
  if (!changes.length) return null;
  const average = changes.reduce((sum, change) => sum + change, 0) / changes.length;
  return average > 0.01 ? "up" : average < -0.01 ? "down" : "flat";
}

export type WeekSession = { id: string; finished: boolean; exercises: Array<{ muscle: string; sets: number }>; done: Array<{ muscle: string; sets: number }> };

function sumSets(items: Array<{ muscle: string; sets: number }>, muscle: string) {
  return items.reduce((sum, item) => sum + (item.muscle === muscle ? item.sets : 0), 0);
}

/** Sets per muscle this week: already done, still to do in the chosen session, and overall. */
export function weeklySets(sessions: WeekSession[], sessionId: string) {
  const pending = (session: WeekSession, muscle: string) => session.finished ? 0
    : Math.max(0, sumSets(session.exercises, muscle) - sumSets(session.done, muscle));
  const selected = sessions.find((session) => session.id === sessionId);
  const muscles = [...new Set(selected?.exercises.map((exercise) => exercise.muscle) ?? [])];
  return muscles.map((muscle) => {
    const done = sessions.reduce((sum, session) => sum + sumSets(session.done, muscle), 0);
    return {
      muscle, done, next: pending(selected!, muscle),
      total: done + sessions.reduce((sum, session) => sum + pending(session, muscle), 0),
    };
  });
}

export function formatNumber(value: number | null | undefined, decimals = 2) {
  return value === null || value === undefined ? "—" : value.toLocaleString("es-ES", { maximumFractionDigits: decimals, useGrouping: "always" });
}

const PLATEAU_RECENT_DAYS = 21;

/**
 * Stuck: trained regularly for three weeks without beating the weeks before.
 * Needs enough sessions on both sides, so a break or a new exercise never counts.
 */
export function isPlateau(logs: Array<{ date: string; sets: LoggedSet[] }>, today: string) {
  const recent: number[] = [];
  const earlier: number[] = [];
  let newest = Infinity;
  for (const log of logs) {
    const age = daysBetween(log.date, today);
    const max = estimatedMax(log.sets);
    if (max === null || age < 0 || age >= TREND_WINDOW_DAYS * 2) continue;
    newest = Math.min(newest, age);
    (age < PLATEAU_RECENT_DAYS ? recent : earlier).push(max);
  }
  return recent.length >= 3 && earlier.length >= 2 && newest <= 14 && Math.max(...recent) <= Math.max(...earlier) * 1.005;
}

/** About ten percent less, in kilos that can actually be loaded. */
export function deloadWeight(sets: LoggedSet[], equipment: string | null | undefined) {
  const top = Math.max(0, ...doneSets(sets).map((set) => set.weight_kg ?? 0));
  const step = isDumbbell(equipment) ? 2 : 2.5;
  const weight = Math.round((top * 0.9) / step) * step;
  return weight > 0 && weight < top ? weight : null;
}

export type ExerciseRecord = { best_max: number | null; top_weight: number };

/** Sets that beat everything done before, including earlier sets of the same day. */
export function recordSets(sets: Array<LoggedSet & { id: string }>, record: ExerciseRecord | null) {
  const ids = new Set<string>();
  if (!record) return ids;
  let { best_max: bestMax, top_weight: topWeight } = record;
  for (const set of sets) {
    if (!set.completed || !set.weight_kg || !set.reps) continue;
    const max = estimatedMax([set]);
    const heavier = set.weight_kg > topWeight;
    // Rounding hides differences the database keeps to more decimals.
    const stronger = max !== null && bestMax !== null && max > bestMax + 0.01;
    if (heavier || stronger) ids.add(set.id);
    topWeight = Math.max(topWeight, set.weight_kg);
    if (max !== null) bestMax = Math.max(bestMax ?? 0, max);
  }
  return ids;
}

export const BAR_WEIGHTS = [20, 15, 10];
const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];

export function usesBarbell(equipment: string | null | undefined) {
  return /^(barra|barbell)/i.test(equipment?.trim() ?? "");
}

/** Plates for each side. `missing` is what cannot be loaded in total, or null when below the bar. */
export function platesPerSide(weight: number, bar: number) {
  if (weight < bar) return null;
  let side = Math.round(((weight - bar) / 2) * 1000) / 1000;
  const plates = PLATES.flatMap((plate) => {
    const count = Math.floor(side / plate + 1e-9);
    side = Math.round((side - count * plate) * 1000) / 1000;
    return Array.from({ length: count }, () => plate);
  });
  return { plates, missing: side * 2 };
}
