"use client";

import { useState } from "react";

export function ExportData() {
  const [busy, setBusy] = useState<string | null>(null);
  const [ready, setReady] = useState<File | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  function save(file: File) {
    const url = URL.createObjectURL(file);
    const link = Object.assign(document.createElement("a"), { href: url, download: file.name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async function prepare(format: "csv" | "json") {
    setBusy(format);
    setMessage(null);
    setReady(null);
    try {
      const response = await fetch(`/api/export?format=${format}`);
      if (!response.ok) throw new Error("export");
      const name = response.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ?? `hybridos.${format}`;
      const file = new File([await response.blob()], name, { type: format === "csv" ? "text/csv" : "application/json" });
      // An installed iPhone app has no downloads: the share sheet saves it, and it needs a new tap.
      if (navigator.canShare?.({ files: [file] })) setReady(file);
      else { save(file); setMessage("Copia descargada."); }
    } catch {
      setMessage("No se ha podido preparar la copia. Vuelve a intentarlo.");
    } finally {
      setBusy(null);
    }
  }

  async function share(file: File) {
    try {
      await navigator.share({ files: [file] });
      setReady(null);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) save(file);
    }
  }

  return (
    <div className="card p-5">
      <p className="font-medium">Copia de tus datos</p>
      <p className="mt-1 text-sm leading-6 text-[var(--muted)]">Las series se abren en Excel o Numbers. «Todo» incluye también plan, cardio y salud, en un archivo técnico.</p>
      <div className="mt-4 grid grid-cols-2 gap-2.5"><button className="secondary-button" disabled={busy !== null} onClick={() => void prepare("csv")} type="button">{busy === "csv" ? "Preparando…" : "Series"}</button><button className="secondary-button" disabled={busy !== null} onClick={() => void prepare("json")} type="button">{busy === "json" ? "Preparando…" : "Todo"}</button></div>
      {ready ? <button className="primary-button mt-2.5 w-full" onClick={() => void share(ready)} type="button">Guardar o enviar</button> : null}
      <p className="mt-2 text-sm text-[var(--muted)] empty:hidden" role="status">{message}</p>
    </div>
  );
}
