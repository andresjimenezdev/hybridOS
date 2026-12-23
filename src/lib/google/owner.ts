/**
 * There is a single workbook and every export rewrites its result tabs, so only
 * the person it belongs to may read or write it. Without the variable nobody
 * does: guessing could replace the owner's rows with someone else's.
 */
export function sheetOwnerId() {
  return process.env.HYBRIDOS_USER_ID?.trim().toLowerCase() || null;
}

export function ownsSheet(userId: string) {
  return sheetOwnerId() === userId.toLowerCase();
}
