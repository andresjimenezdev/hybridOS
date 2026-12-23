"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

export function DayStrip({ days, selected }: { days: Array<{ date: string; label: string }>; selected: string }) {
  const strip = useRef<HTMLElement>(null);
  useEffect(() => {
    const active = strip.current?.querySelector<HTMLElement>("[aria-current]");
    if (strip.current && active) strip.current.scrollLeft = active.offsetLeft - 24;
  }, [selected]);
  return (
    <nav aria-label="Elegir día" className="no-scrollbar relative -ml-6 flex flex-1 items-center gap-6 overflow-x-auto whitespace-nowrap pl-6 pr-12 [mask-image:linear-gradient(to_right,#000_75%,transparent)]" ref={strip}>
      {days.map((day) => day.date === selected
        ? <h1 aria-current="date" className="page-title" key={day.date}>{day.label}</h1>
        : <Link className="page-title flex min-h-11 items-center text-[#858585]" href={`/hoy?day=${day.date}`} key={day.date} scroll={false}>{day.label}</Link>)}
    </nav>
  );
}
