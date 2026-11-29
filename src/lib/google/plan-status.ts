import { AI_PLAN_STATUS_HEADERS, type PlanParseError, type PlanRow } from "./contracts";
import type { SheetValue } from "./sheets";

/**
 * Outcome of one AI_PLAN session (or discarded row) in the latest import.
 * Written to AI_PLAN_STATUS so the external planner can see what HybridOS accepted.
 */
export type PlanStatusResult =
  | "imported"        // created or updated from this version of the plan
  | "unchanged"       // same updated_at as the stored version; nothing to do
  | "needs_review"    // stored, but exercises could not be resolved; the user must act
  | "update_pending"  // session is in progress; the user must accept or reject the change
  | "locked"          // session already completed; history is immutable
  | "rejected"        // row or session not imported (invalid fields or unsupported type)
  | "error";          // unexpected failure while saving in Supabase

export type PlanStatusEntry = {
  sessionKey: string;
  date: string;
  sessionName: string;
  sheetRows: number[];
  result: PlanStatusResult;
  hybridosStatus: string | null;
  sourceUpdatedAt: string | null;
  message: string;
};

export function sessionStatusBase(rows: PlanRow[]) {
  const head = rows[0]!;
  return {
    sessionKey: head.sessionKey,
    date: head.date,
    sessionName: head.sessionName,
    sheetRows: rows.flatMap((row) => (row.sheetRow ? [row.sheetRow] : [])).sort((a, b) => a - b),
  };
}

export function parseErrorStatus(error: PlanParseError): PlanStatusEntry {
  return {
    sessionKey: error.sessionKey, date: "", sessionName: "",
    sheetRows: error.sheetRow ? [error.sheetRow] : [], result: "rejected",
    hybridosStatus: null, sourceUpdatedAt: null, message: error.message,
  };
}

const resultOrder: Record<PlanStatusResult, number> = {
  error: 0, rejected: 1, needs_review: 2, update_pending: 3, imported: 4, locked: 5, unchanged: 6,
};

/** Builds the full AI_PLAN_STATUS table: problems first, then by date and session_key. */
export function buildPlanStatusRows(entries: PlanStatusEntry[], checkedAt: string): SheetValue[][] {
  const sorted = [...entries].sort((a, b) =>
    resultOrder[a.result] - resultOrder[b.result]
    || a.date.localeCompare(b.date)
    || a.sessionKey.localeCompare(b.sessionKey)
    || (a.sheetRows[0] ?? 0) - (b.sheetRows[0] ?? 0));
  return [
    AI_PLAN_STATUS_HEADERS.slice() as unknown as SheetValue[],
    ...sorted.map((entry) => [
      checkedAt, entry.sessionKey, entry.date, entry.sessionName, entry.sheetRows.join(","),
      entry.result, entry.hybridosStatus ?? "", entry.sourceUpdatedAt ?? "", entry.message,
    ]),
  ];
}
