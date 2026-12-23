"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function StravaSync() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function sync() {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/strava/sync?manual", { method: "POST" });
      if (!response.ok) throw new Error("sync");
      const { added } = await response.json() as { added: number };
      setMessage(added ? `${added} ${added === 1 ? "carrera nueva" : "carreras nuevas"}` : "Todo al día");
    } catch {
      setMessage("Strava no ha respondido. Vuelve a intentarlo en unos minutos.");
    } finally {
      setBusy(false);
      router.refresh();
    }
  }

  return (
    <>
      <button className="secondary-button mt-4 w-full" disabled={busy} onClick={() => void sync()} type="button">{busy ? "Comprobando…" : "Buscar carreras nuevas"}</button>
      <p className="mt-2 text-center text-sm text-[var(--muted)] empty:hidden" role="status">{message}</p>
    </>
  );
}
