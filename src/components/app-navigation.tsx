"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Icon, type IconName } from "@/components/icon";

const items: Array<{ href: string; label: string; icon: IconName; sections: string[] }> = [
  { href: "/progreso", label: "Progreso", icon: "chart", sections: ["/progreso"] },
  { href: "/hoy", label: "Entreno", icon: "barbell", sections: ["/hoy", "/entrenar", "/planificacion"] },
  { href: "/salud", label: "Salud", icon: "heart", sections: ["/salud", "/ajustes"] },
];

export function AppNavigation({ hasActiveSession }: { hasActiveSession: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  // The workout screen brings its own header.
  if (/^\/entrenar\/fuerza\/[^/]+$/.test(pathname)) return null;
  const selectedPath = isPending && pendingHref ? pendingHref : pathname;
  return (
    <nav aria-label="Navegación principal" className="topbar">
      <div className="mx-auto flex max-w-2xl justify-between">
        {items.map((item) => {
          const active = item.sections.some((section) => selectedPath === section || selectedPath.startsWith(`${section}/`));
          return (
            <Link aria-current={active ? "page" : undefined}
              className={`relative grid h-12 place-items-center rounded-2xl transition-[width,background-color] duration-200 ${active ? "w-[5.25rem] bg-[#8c8c8c] text-black" : "w-12 bg-[#2a2a2a] text-[#c4c4c4]"}`}
              href={item.href} key={item.href} onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                setPendingHref(item.href);
                startTransition(() => router.push(item.href));
              }} prefetch={pathname === item.href ? false : true}>
              <Icon name={item.icon} />
              <span className="sr-only">{item.label}{item.href === "/hoy" && hasActiveSession ? " (sesión en curso)" : ""}</span>
              {item.href === "/hoy" && hasActiveSession ? <span aria-hidden="true" className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full border-2 border-[#2a2a2a] bg-[var(--success)]" /> : null}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
