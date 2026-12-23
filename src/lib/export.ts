export type ExportCell = string | number | boolean | null | undefined;

/** Semicolons and decimal commas, as spreadsheets in Spanish expect. */
export function toCsv(rows: ExportCell[][]) {
  const cell = (value: ExportCell) => {
    if (value === null || value === undefined) return "";
    if (typeof value === "number") return String(value).replace(".", ",");
    if (typeof value === "boolean") return value ? "sí" : "no";
    // A leading quote keeps a spreadsheet from running text as a formula.
    const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[;"\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return `\uFEFF${rows.map((row) => row.map(cell).join(";")).join("\r\n")}\r\n`;
}
