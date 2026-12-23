import type { ReactNode } from "react";

export function SectionHeading({ eyebrow, title, action }: { eyebrow?: string; title: string; action?: ReactNode }) {
  return (
    <header className="mb-5 flex items-center justify-between gap-4">
      <div className="min-w-0"><h1 className="page-title">{title}</h1>{eyebrow ? <p className="mt-1 text-[0.9375rem] text-[var(--muted)]">{eyebrow}</p> : null}</div>
      {action}
    </header>
  );
}
