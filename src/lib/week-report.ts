import { addDays } from "@/lib/date";
import { estimatedMax, isPlateau, type HistoryLog } from "@/lib/training";

/** What happened in a week, compared with the eight before it. */
export function weekReport(logs: HistoryLog[], weekStart: string) {
  const weekEnd = addDays(weekStart, 6);
  const inWeek = logs.filter((log) => log.date >= weekStart && log.date <= weekEnd && log.sets.some((set) => set.completed));
  const before = logs.filter((log) => log.date < weekStart);
  const volumeOf = (items: HistoryLog[]) => items.flatMap((log) => log.sets).filter((set) => set.completed)
    .reduce((sum, set) => sum + (set.weight_kg ?? 0) * (set.reps ?? 0), 0);
  const volume = volumeOf(inWeek);
  const previousVolume = volumeOf(before.filter((log) => log.date >= addDays(weekStart, -7)));

  const improved: Array<{ id: string; name: string; gain: number }> = [];
  const stuck: Array<{ id: string; name: string }> = [];
  const pain: Array<{ id: string; name: string }> = [];
  for (const id of new Set(inWeek.map((log) => log.exercise_id))) {
    const now = inWeek.filter((log) => log.exercise_id === id);
    const earlier = before.filter((log) => log.exercise_id === id);
    const exercise = { id, name: now[0].name ?? "Ejercicio" };
    const best = (items: HistoryLog[]) => Math.max(0, ...items.map((log) => estimatedMax(log.sets) ?? 0));
    const gain = best(now) - best(earlier);
    if (best(earlier) && gain / best(earlier) > 0.005) improved.push({ ...exercise, gain });
    else if (isPlateau([...now, ...earlier], weekEnd)) stuck.push(exercise);
    if (now.some((log) => log.pain)) pain.push(exercise);
  }
  return {
    sets: inWeek.flatMap((log) => log.sets).filter((set) => set.completed).length, volume,
    volumeChange: previousVolume && volume ? Math.round((volume / previousVolume - 1) * 100) : null,
    improved: improved.sort((a, b) => b.gain - a.gain), stuck, pain,
  };
}
