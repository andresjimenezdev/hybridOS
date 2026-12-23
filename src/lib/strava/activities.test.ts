import { describe, expect, it } from "vitest";
import { matchPlanned, toRun, withoutManual, type ManualRun, type StravaActivity } from "./activities";

const activity = (values: Partial<StravaActivity> = {}): StravaActivity => ({
  id: 101, sport_type: "Run", start_date: "2026-12-22T18:00:00Z", distance: 6204, moving_time: 2100, average_heartrate: 148.6, max_heartrate: 171, ...values,
});
const run = (values: Partial<StravaActivity> = {}) => toRun(activity(values))!;
const manual = (values: Partial<ManualRun> = {}): ManualRun => ({ id: "m", performed_at: "2026-12-22T12:00:00Z", duration_seconds: 2160, distance_km: 6, strava_url: null, ...values });

describe("toRun", () => {
  it("converts units and links back to Strava", () => {
    expect(run()).toMatchObject({ external_id: "101", distance_km: 6.2, duration_seconds: 2100, average_pace_seconds: 339, average_heart_rate: 149, max_heart_rate: 171, strava_url: "https://www.strava.com/activities/101" });
  });
  it("skips other sports and empty recordings", () => {
    expect(toRun(activity({ sport_type: "Ride" }))).toBeNull();
    expect(toRun(activity({ moving_time: 0 }))).toBeNull();
    expect(run({ sport_type: "TrailRun", distance: 0 })).toMatchObject({ distance_km: null, average_pace_seconds: null });
  });
});

describe("withoutManual", () => {
  it("hides a run already written by hand, by link or by similarity", () => {
    expect(withoutManual([run()], [manual()])).toEqual([]);
    expect(withoutManual([run()], [manual({ distance_km: 12, strava_url: "https://www.strava.com/activities/101" })])).toEqual([]);
  });
  it("keeps different runs, and each entry hides only one", () => {
    expect(withoutManual([run()], [manual({ distance_km: 10 })])).toHaveLength(1);
    expect(withoutManual([run()], [manual({ performed_at: "2026-12-21T12:00:00Z" })])).toHaveLength(1);
    expect(withoutManual([run()], [manual({ strava_url: "https://www.strava.com/activities/999" })])).toHaveLength(1);
    expect(withoutManual([run(), run({ id: 102 })], [manual()])).toHaveLength(1);
  });
});

it("gives each planned run of the day the most similar one", () => {
  const plans = [{ id: "short", scheduled_date: "2026-12-22", target_distance_km: 6 }, { id: "long", scheduled_date: "2026-12-22", target_distance_km: 12 }, { id: "other", scheduled_date: "2026-12-23", target_distance_km: 6 }];
  expect([...matchPlanned([run({ id: 1, distance: 11800 }), run({ id: 2 })], plans)].sort()).toEqual([["1", "long"], ["2", "short"]]);
  // Just after midnight in Madrid belongs to the next day.
  expect([...matchPlanned([run({ start_date: "2026-12-22T23:30:00Z" })], plans)]).toEqual([["101", "other"]]);
});
