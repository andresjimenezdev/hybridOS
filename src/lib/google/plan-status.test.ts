import { beforeEach, describe, expect, it, vi } from "vitest";

import { AI_PLAN_HEADERS, AI_PLAN_STATUS_HEADERS, parsePlanRows } from "./contracts";
import { buildPlanStatusRows, type PlanStatusEntry } from "./plan-status";

const readSheet = vi.fn();
vi.mock("./sheets", () => ({
  readSheet: (...args: unknown[]) => readSheet(...args),
  ensureSheetTabs: vi.fn(),
  replaceSheetTables: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

const row = (values: Record<string, string>) => AI_PLAN_HEADERS.map((header) => values[header] ?? "");

describe("AI_PLAN row diagnostics", () => {
  it("reports real sheet row numbers even with blank rows in between", () => {
    const result = parsePlanRows([
      AI_PLAN_HEADERS.slice(),
      row({ date: "2026-12-01", session_key: "w49_a", session_type: "strength", session_name: "Full Body A" }),
      [],
      row({ date: "01/12/2026", session_key: "w49_b", session_type: "running", session_name: "Rodaje" }),
    ]);
    expect(result.rows[0]?.sheetRow).toBe(2);
    expect(result.rowErrors).toEqual([{ sheetRow: 4, sessionKey: "w49_b", message: "Fila descartada. Campo inválido o vacío: date (YYYY-MM-DD)." }]);
  });
});

describe("AI_PLAN_STATUS table", () => {
  const entry = (overrides: Partial<PlanStatusEntry>): PlanStatusEntry => ({
    sessionKey: "k", date: "2026-12-01", sessionName: "S", sheetRows: [2], result: "imported",
    hybridosStatus: "planned", sourceUpdatedAt: null, message: "ok", ...overrides,
  });

  it("uses canonical headers and lists problems before successes", () => {
    const rows = buildPlanStatusRows([
      entry({ sessionKey: "ok", result: "imported" }),
      entry({ sessionKey: "bad", result: "update_pending", sheetRows: [5, 3] }),
      entry({ sessionKey: "", date: "", result: "rejected", hybridosStatus: null }),
    ], "2026-11-29T10:00:00.000Z");
    expect(rows[0]).toEqual(AI_PLAN_STATUS_HEADERS.slice());
    expect(rows.slice(1).map((item) => item[5])).toEqual(["rejected", "update_pending", "imported"]);
    expect(rows[2]?.[4]).toBe("5,3");
    expect(rows[1]?.[6]).toBe("");
  });

  it("is deterministic for identical input", () => {
    const entries = [entry({ sessionKey: "b" }), entry({ sessionKey: "a" })];
    expect(buildPlanStatusRows(entries, "t")).toEqual(buildPlanStatusRows([...entries].reverse(), "t"));
  });
});

describe("syncPlanFromGoogle status publishing", () => {
  beforeEach(() => readSheet.mockReset());

  it("publishes a rejection when the AI_PLAN contract drifted, without touching Supabase", async () => {
    const { syncPlanFromGoogle } = await import("./sync-plan");
    readSheet.mockResolvedValue([["date", "session_key"]]);
    const supabase = new Proxy({}, { get: () => { throw new Error("Supabase must not be used"); } });
    const publish = vi.fn().mockResolvedValue(undefined);
    const summary = await syncPlanFromGoogle(supabase as never, "user", publish);
    expect(publish).toHaveBeenCalledOnce();
    const [entries] = publish.mock.calls[0] as [PlanStatusEntry[]];
    expect(entries).toHaveLength(1);
    expect(entries[0]?.result).toBe("rejected");
    expect(entries[0]?.message).toContain("plan_id, week_start");
    expect(summary.rejected).toBe(1);
  });

  it("never throws when writing the status tab fails", async () => {
    const { syncPlanFromGoogle } = await import("./sync-plan");
    readSheet.mockResolvedValue([["wrong"]]);
    const summary = await syncPlanFromGoogle({} as never, "user", vi.fn().mockRejectedValue(new Error("Google down")));
    expect(summary.errors.at(-1)).toBe("No se pudo escribir AI_PLAN_STATUS: Google down");
  });
});
