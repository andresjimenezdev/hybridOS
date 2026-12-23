export type LoggedSet = { set_number: number; weight_kg: number | null; reps: number | null; completed: boolean };
export type HistoryLog = { exercise_id: string; date: string; muscle: string; sets: LoggedSet[] };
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

/** Kilos to add when every set reached the top of the rep range last time; otherwise null. */
export function progression({ previous, targetSets, repsMax, equipment, today }: {
  previous: { date: string; sets: LoggedSet[] } | null; targetSets: number | null; repsMax: number | null; equipment?: string | null; today: string;
}) {
  if (!previous || !repsMax || daysBetween(previous.date, today) > PROGRESSION_MAX_AGE_DAYS) return null;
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
