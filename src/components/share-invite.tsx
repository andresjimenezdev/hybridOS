"use client";

import { useState } from "react";

export function ShareInvite({ path }: { path: string }) {
  const [message, setMessage] = useState<string | null>(null);

  async function share() {
    const url = `${window.location.origin}${path}`;
    try {
      if (navigator.share) await navigator.share({ title: "HybridOS", text: "Sigue mi rutina en HybridOS", url });
      else {
        await navigator.clipboard.writeText(url);
        setMessage("Enlace copiado");
      }
    } catch (error) {
      // Closing the share sheet is not a failure.
      if (!(error instanceof DOMException && error.name === "AbortError")) setMessage(url);
    }
  }

  return (
    <>
      <button className="primary-button w-full" onClick={() => void share()} type="button">Compartir enlace</button>
      <p className="mt-2 break-all text-center text-sm text-[var(--muted)] empty:hidden" role="status">{message}</p>
    </>
  );
}
