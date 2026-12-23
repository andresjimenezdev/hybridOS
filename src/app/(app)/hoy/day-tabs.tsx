"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, useEffect, useRef, type ReactNode } from "react";
import { Icon } from "@/components/icon";

type Day = { date: string; label: string; weekStart: string; content: ReactNode };

/** Every day arrives with the page, so changing day never waits for the network. */
export function DayTabs({ days, today }: { days: Day[]; today: string }) {
  const strip = useRef<HTMLElement>(null);
  const requested = useSearchParams().get("day");
  const selected = days.find((day) => day.date === requested) ?? days.find((day) => day.date === today) ?? days[0];

  useEffect(() => {
    const active = strip.current?.querySelector<HTMLElement>("[aria-current]");
    if (strip.current && active) strip.current.scrollLeft = active.offsetLeft - 24;
  }, [selected.date]);

  return (
    <>
      <div className="flex items-center gap-2">
        <nav aria-label="Elegir día" className="no-scrollbar relative -ml-6 flex flex-1 items-center gap-6 overflow-x-auto whitespace-nowrap pl-6 pr-12 [mask-image:linear-gradient(to_right,#000_75%,transparent)]" ref={strip}>
          {days.map((day) => day.date === selected.date
            ? <h1 aria-current="date" className="page-title flex min-h-11 items-center" key={day.date}>{day.label}</h1>
            : <button className="min-h-11 text-[#858585]" key={day.date} onClick={() => window.history.replaceState(null, "", day.date === today ? "/hoy" : `/hoy?day=${day.date}`)} type="button"><span className="page-title">{day.label}</span></button>)}
        </nav>
        <Link aria-label="Ver la semana" className="icon-button" href={`/entrenar?week=${selected.weekStart}`}><Icon name="chevronDown" size={20} /></Link>
      </div>
      <Fragment key={selected.date}>{selected.content}</Fragment>
    </>
  );
}
