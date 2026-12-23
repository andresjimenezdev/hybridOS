import { addDays, isoWeekStart } from "./date";

export type ProgressRange = "4w" | "3m" | "6m" | "all";

export const progressRanges: Array<{ value: ProgressRange; label: string; days: number | null }> = [
  { value: "4w", label: "4 semanas", days: 28 },
  { value: "3m", label: "3 meses", days: 91 },
  { value: "6m", label: "6 meses", days: 182 },
  { value: "all", label: "Todo", days: null },
];

export function rangeStart(today: string, range: ProgressRange) {
  const selected = progressRanges.find((item) => item.value === range);
  const days = selected ? selected.days : 28;
  return days === null ? null : addDays(today, -(days - 1));
}

export function weeklyTotals(entries: Array<{ date: string; value: number }>) {
  const totals = new Map<string, number>();
  for (const entry of entries) {
    const week = isoWeekStart(entry.date.slice(0, 10));
    totals.set(week, (totals.get(week) ?? 0) + entry.value);
  }
  return [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value }));
}

export function trendPercent(values: number[]) {
  if (values.length < 2 || values[0] === 0) return null;
  return ((values.at(-1)! - values[0]) / Math.abs(values[0])) * 100;
}

export function round(value: number, decimals = 1) {
  const multiplier = 10 ** decimals;
  return Math.round(value * multiplier) / multiplier;
}

/** One value per day, oldest first. A value typed by hand wins over an imported one. */
export function dailyValues(entries: Array<{ date: string; source: string; value: number | null }>) {
  const values = new Map<string, number>();
  for (const entry of entries.toSorted((a, b) => a.date.localeCompare(b.date) || Number(a.source === "manual") - Number(b.source === "manual"))) {
    if (entry.value !== null) values.set(entry.date, entry.value);
  }
  return [...values].map(([date, value]) => ({ date, value }));
}

/** Adds the weeks without records as zero, so a break is visible in a chart. */
export function fillWeeks(entries: Array<{ date: string; value: number }>, until: string) {
  if (!entries.length) return [];
  const values = new Map(entries.map((entry) => [entry.date, entry.value]));
  const weeks: Array<{ date: string; value: number }> = [];
  for (let week = entries[0].date; week <= until; week = addDays(week, 7)) weeks.push({ date: week, value: values.get(week) ?? 0 });
  return weeks;
}
