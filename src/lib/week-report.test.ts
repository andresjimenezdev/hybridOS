import { expect, it } from "vitest";
import type { HistoryLog } from "./training";
import { weekReport } from "./week-report";

const log = (exercise_id: string, date: string, weight: number, pain = false): HistoryLog => ({
  exercise_id, name: exercise_id.toUpperCase(), date, muscle: "Pecho", pain, sets: [{ set_number: 1, weight_kg: weight, reps: 10, completed: true }],
});

it("sums up what went up, what is stuck and what hurt", () => {
  const report = weekReport([
    log("press", "2026-12-16", 62.5), log("press", "2026-12-09", 60),
    ...["2026-12-18", "2026-12-11", "2026-12-04", "2026-11-27", "2026-11-20"].map((date) => log("remo", date, 50)),
    log("curl", "2026-12-16", 10, true), log("curl", "2026-12-23", 99),
  ], "2026-12-14");
  expect(report).toMatchObject({ sets: 3, volume: 1225, volumeChange: 11 });
  expect(report.improved.map((item) => item.id)).toEqual(["press"]);
  expect(report.improved[0].gain).toBeCloseTo(3.33);
  expect(report.stuck).toEqual([{ id: "remo", name: "REMO" }]);
  expect(report.pain).toEqual([{ id: "curl", name: "CURL" }]);
});

it("handles an empty week", () => {
  expect(weekReport([], "2026-12-14")).toEqual({ sets: 0, volume: 0, volumeChange: null, improved: [], stuck: [], pain: [] });
});
