"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { forgetPages, keepPages } from "@/lib/offline";

const KEEP_EVERY_MS = 10_000;
const keptAt = new Map<string, number>();

export function PwaRegister() {
  const pathname = usePathname();
  const router = useRouter();
  const [copyOf, setCopyOf] = useState<string | null>(null);

  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      void navigator.serviceWorker.register("/sw.js");
    }
  }, []);

  useEffect(() => {
    // Signed out: nothing personal stays behind to be opened without connection.
    if (pathname === "/login" || pathname === "/") forgetPages();
    if ((pathname !== "/hoy" && pathname !== "/entrenar") || Date.now() - (keptAt.get(pathname) ?? 0) < KEEP_EVERY_MS) return;
    // Later on, so that it never competes with what is on screen.
    const timer = setTimeout(() => {
      if (!navigator.onLine) return;
      keptAt.set(pathname, Date.now());
      keepPages([pathname]);
    }, 3000);
    return () => clearTimeout(timer);
  }, [pathname]);

  useEffect(() => {
    const root = document.documentElement;
    const frame = requestAnimationFrame(() => setCopyOf(root.dataset.copy ?? null));
    const onOnline = () => {
      if (!root.dataset.copy) return;
      delete root.dataset.copy;
      setCopyOf(null);
      router.refresh();
    };
    window.addEventListener("online", onOnline);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("online", onOnline); };
  }, [router]);

  if (!copyOf) return null;
  const time = new Intl.DateTimeFormat("es-ES", { weekday: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(copyOf));
  return (
    <div className="flex items-center justify-center gap-3 bg-[var(--raised)] px-4 pb-1 pt-[max(0.25rem,env(safe-area-inset-top))] text-sm" role="status">
      <span>Sin conexión · copia del {time}</span><button className="min-h-11 underline underline-offset-4" onClick={() => window.location.reload()} type="button">Reintentar</button>
    </div>
  );
}
