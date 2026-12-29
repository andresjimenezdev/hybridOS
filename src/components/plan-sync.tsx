"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icon";

const CHECK_INTERVAL_MS = 5 * 60 * 1000;

export function PlanSync() {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const syncingRef = useRef(false);

  const sync = useCallback(async (manual = false) => {
    if (syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    try {
      // After the plan, so that a run can be matched with what was planned.
      const importRuns = async () => {
        const response = await fetch(`/api/strava/sync${manual ? "?manual" : ""}`, { method: "POST" }).catch(() => null);
        const runs = response?.ok ? await response.json() as { added: number; changed: number } : null;
        if (runs?.added) setMessage(runs.added === 1 ? "Carrera importada de Strava" : `${runs.added} carreras importadas`);
        if (runs?.changed) router.refresh();
      };
      const response = await fetch("/api/google/sync-plan", { method: "POST" }).finally(() => { void importRuns(); });
      if (!response.ok && response.status !== 207) throw new Error("sync unavailable");
      const result = await response.json() as { updated?: number; needsReview?: number; updatesAvailable?: number; rejected?: number; errors?: string[] };
      sessionStorage.setItem("hybridos:last-plan-check", String(Date.now()));
      if ((result.updated ?? 0) > 0) setMessage("Plan actualizado");
      else if (manual) setMessage("Plan al día");
      if ((result.needsReview ?? 0) > 0 || (result.updatesAvailable ?? 0) > 0) setMessage("Plan actualizado · revisión necesaria");
      else if ((result.rejected ?? 0) > 0) setMessage("Filas del plan rechazadas · ver AI_PLAN_STATUS");
      else if (result.errors?.length) setMessage("Parte del plan no se ha guardado · ver AI_PLAN_STATUS");
      // Rendering everything again is only worth it when something changed.
      if (manual || [result.updated, result.needsReview, result.updatesAvailable].some((count) => (count ?? 0) > 0)) router.refresh();
    } catch {
      if (manual) setMessage("No se pudo comprobar el plan");
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [router]);

  useEffect(() => {
    const lastCheck = Number(sessionStorage.getItem("hybridos:last-plan-check") ?? 0);
    if (Date.now() - lastCheck > CHECK_INTERVAL_MS) {
      const frame = requestAnimationFrame(() => { void sync(); });
      return () => cancelAnimationFrame(frame);
    }
  }, [sync]);

  // An installed app stays open for days: catch up when it comes back.
  useEffect(() => {
    let hiddenAt = Date.now();
    const onChange = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (navigator.onLine && Date.now() - hiddenAt > CHECK_INTERVAL_MS) { router.refresh(); void sync(); }
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, [router, sync]);

  return (
    <>
      <button aria-label="Comprobar si hay cambios en el plan" className="-my-3 grid h-11 w-11 shrink-0 place-items-center text-[var(--muted)]" disabled={syncing} onClick={() => void sync(true)} type="button">
        <span className={syncing ? "motion-safe:animate-spin" : ""}><Icon name="refresh" size={17} /></span>
      </button>
      <span className="min-w-0 truncate" role="status">{message}</span>
    </>
  );
}
