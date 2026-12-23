const paths = {
  barbell: "M4 9v6M7.5 6v12M16.5 6v12M20 9v6M7.5 12h9",
  chart: "M4 19V13M10 19V5M16 19V9M21 19H3",
  heart: "M12 20S4 15.5 4 9.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.5 12 20 12 20Z",
  up: "M12 17V7M7.5 11.5 12 7l4.5 4.5",
  down: "M12 7v10M7.5 12.5 12 17l4.5-4.5",
  minus: "M6 12h12",
  plus: "M6 12h12M12 6v12",
  check: "M7 12.5l3.5 3.5L17 9",
  close: "M7 7l10 10M17 7 7 17",
  list: "M5 7h14M5 12h14M5 17h9",
  chevronDown: "M7 10l5 5 5-5",
  chevronLeft: "M15 6l-6 6 6 6",
  chevronRight: "M9 6l6 6-6 6",
  trophy: "M8 4h8v5a4 4 0 0 1-8 0ZM8 5.5H4.5c0 3 1.2 4.5 3.8 5M16 5.5h3.5c0 3-1.2 4.5-3.8 5M12 13v4M8.5 20h7M10 17h4v3h-4Z",
  swap: "M4 8h14M14.5 4.5 18 8l-3.5 3.5M20 16H6M9.5 12.5 6 16l3.5 3.5",
  clock: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18ZM12 7.5V12H8.5",
  settings: "M4 8h9M17 8h3M4 16h3M11 16h9M15 5.5v5M9 13.5v5",
  refresh: "M19 8a8 8 0 1 0 1 6M19.5 4v4.5H15",
  run: "M13 4.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 0 0-3 0M7 10l4-2.5 3 3 3 1M11 7.5 9.5 13l3.5 2.5V21M9.5 13 8 17H4",
  mobility: "M10.7 4.5a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 0 0-2.6 0M5 9h14M12 9v5M12 14l-5 6M12 14l5 6",
  rest: "M20 14.5A8.5 8.5 0 0 1 9.5 4A8.5 8.5 0 1 0 20 14.5Z",
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 22, strokeWidth = 2 }: { name: IconName; size?: number; strokeWidth?: number }) {
  return <svg aria-hidden="true" className="shrink-0" fill="none" height={size} stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} viewBox="0 0 24 24" width={size}><path d={paths[name]} /></svg>;
}

/** Filled circle with a small glyph: progress arrows and completed marks. */
export function Badge({ name, size = 18, tone = "success" }: { name: IconName; size?: number; tone?: "success" | "neutral" }) {
  return <span aria-hidden="true" className={`inline-grid shrink-0 place-items-center rounded-full text-[var(--background)] ${tone === "success" ? "bg-[var(--success)]" : "bg-[#a8a8a8]"}`} style={{ width: size, height: size }}><Icon name={name} size={size - 3} strokeWidth={3} /></span>;
}
