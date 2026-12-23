import { describe, expect, it } from "vitest";
import { estimatedMax, muscleTrend, progression, suggestedSet, weeklySets, type LoggedSet } from "./training";

const sets = (weight: number | null, ...reps: number[]): LoggedSet[] => reps.map((value, index) => ({ set_number: index + 1, weight_kg: weight, reps: value, completed: true }));
const base = { targetSets: 3, repsMax: 10, today: "2026-12-23" };

describe("progression", () => {
  it("adds weight only when every set reached the top of the range", () => {
    expect(progression({ ...base, previous: { date: "2026-12-16", sets: sets(22, 10, 10, 10) }, equipment: "Mancuernas" })).toBe(2);
    expect(progression({ ...base, previous: { date: "2026-12-16", sets: sets(60, 10, 11, 10) }, equipment: "Barra" })).toBe(2.5);
    expect(progression({ ...base, previous: { date: "2026-12-16", sets: sets(60, 10, 10, 9) } })).toBeNull();
  });

  it("ignores missing sets, bodyweight work, timed targets and old sessions", () => {
    expect(progression({ ...base, previous: { date: "2026-12-16", sets: sets(60, 10, 10) } })).toBeNull();
    expect(progression({ ...base, previous: { date: "2026-12-16", sets: sets(null, 10, 10, 10) } })).toBeNull();
    expect(progression({ ...base, repsMax: null, previous: { date: "2026-12-16", sets: sets(60, 10, 10, 10) } })).toBeNull();
    expect(progression({ ...base, previous: { date: "2026-10-01", sets: sets(60, 10, 10, 10) } })).toBeNull();
    expect(progression({ ...base, previous: null })).toBeNull();
  });
});

describe("suggestedSet", () => {
  it("repeats the matching set, or restarts the range at the new weight", () => {
    const previous = sets(60, 10, 9);
    expect(suggestedSet({ previous, index: 1, increase: null, repsMin: 8 })).toEqual({ weight: 60, reps: 9 });
    expect(suggestedSet({ previous, index: 4, increase: null, repsMin: 8 })).toEqual({ weight: 60, reps: 9 });
    expect(suggestedSet({ previous, index: 0, increase: 2.5, repsMin: 8 })).toEqual({ weight: 62.5, reps: 8 });
    expect(suggestedSet({ previous: [], index: 0, increase: null, repsMin: 8 })).toEqual({ weight: null, reps: 8 });
  });
});

it("estimates the one-rep maximum from completed sets of up to 12 reps", () => {
  expect(estimatedMax(sets(90, 10))).toBeCloseTo(120);
  expect(estimatedMax(sets(100, 1))).toBe(100);
  expect(estimatedMax(sets(40, 15))).toBeNull();
  expect(estimatedMax([{ ...sets(90, 10)[0], completed: false }])).toBeNull();
});

it("compares like with like when reading a muscle trend", () => {
  const log = (date: string, weight: number, exercise = "a") => ({ exercise_id: exercise, date, muscle: "Pecho", sets: sets(weight, 10) });
  expect(muscleTrend([log("2026-12-20", 62), log("2026-11-20", 60)], "Pecho", base.today)).toBe("up");
  expect(muscleTrend([log("2026-12-20", 60), log("2026-11-20", 60)], "Pecho", base.today)).toBe("flat");
  expect(muscleTrend([log("2026-12-20", 100, "b"), log("2026-11-20", 60)], "Pecho", base.today)).toBeNull();
});

it("counts done, next and total weekly sets without counting a set twice", () => {
  const plan = [{ muscle: "Pecho", sets: 3 }];
  const sessions = [
    { id: "mon", finished: true, exercises: plan, done: [{ muscle: "Pecho", sets: 2 }] },
    { id: "wed", finished: false, exercises: plan, done: [{ muscle: "Pecho", sets: 1 }] },
    { id: "fri", finished: false, exercises: plan, done: [] },
  ];
  expect(weeklySets(sessions, "wed")).toEqual([{ muscle: "Pecho", done: 3, next: 2, total: 8 }]);
  expect(weeklySets(sessions, "mon")).toEqual([{ muscle: "Pecho", done: 3, next: 0, total: 8 }]);
});
