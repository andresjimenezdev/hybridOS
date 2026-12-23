"use client";

import { useSyncExternalStore } from "react";
import { BAR_WEIGHTS, formatNumber, platesPerSide } from "@/lib/training";

const KEY = "hybridos:bar-weight";
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const stored = () => Number(localStorage.getItem(KEY)) || BAR_WEIGHTS[0];

/** What to load on each side. Tapping it changes the weight of the bar. */
export function PlateHint({ weight }: { weight: number }) {
  const bar = useSyncExternalStore(subscribe, stored, () => BAR_WEIGHTS[0]);
  const load = platesPerSide(weight, bar);
  const text = !load ? "Menos que la barra" : !load.plates.length ? "Barra sola" : `${load.plates.map((plate) => formatNumber(plate)).join(" + ")} por lado`;
  return (
    <button className="flex min-h-11 w-full items-center justify-center gap-2 text-[0.9375rem] text-[#c8c8c8]" onClick={() => {
      localStorage.setItem(KEY, String(BAR_WEIGHTS[(BAR_WEIGHTS.indexOf(bar) + 1) % BAR_WEIGHTS.length]));
      listeners.forEach((listener) => listener());
    }} type="button">
      <span>{text}{load?.missing ? ` · sobran ${formatNumber(load.missing)} kg` : ""}</span><span className="rounded-full bg-[var(--raised)] px-2.5 py-1 text-[0.8125rem]"><span className="sr-only">Cambiar barra, ahora </span>Barra {bar} kg</span>
    </button>
  );
}
