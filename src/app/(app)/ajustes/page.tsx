import Link from "next/link";
import { reconcileLegacyStrength, retryGoogleSync } from "./actions";
import { signOut } from "@/app/auth/actions";
import { Icon } from "@/components/icon";
import { SectionHeading } from "@/components/section-heading";
import { createClient } from "@/lib/supabase/server";

type SyncLog = { id: string; direction: string; entity_type: string; status: string; attempted_at: string | null; completed_at: string | null; error_message: string | null };

function time(value: string | null) {
  return value ? new Intl.DateTimeFormat("es-ES", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" }).format(new Date(value)) : "Nunca";
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ reconciled?: string }> }) {
  const { reconciled } = await searchParams;
  const supabase = await createClient();
  const [{ data }, { data: appleHealth }] = await Promise.all([
    supabase.from("sync_log").select("id,direction,entity_type,status,attempted_at,completed_at,error_message")
      .order("created_at", { ascending: false }).limit(30),
    supabase.from("health_metrics").select("updated_at").eq("source", "apple_health")
      .order("updated_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const logs = (data ?? []) as SyncLog[];
  const latestInbound = logs.find((log) => log.direction === "inbound");
  const latestOutbound = logs.find((log) => log.direction === "outbound");
  const pending = logs.filter((log) => log.direction === "outbound" && log.status !== "success");
  return (
    <main>
      <SectionHeading action={<Link aria-label="Volver a Salud" className="icon-button" href="/salud"><Icon name="close" size={20} /></Link>} title="Ajustes" />
      <section className="card divide-y divide-[var(--line)]"><div className="flex items-center justify-between p-5"><div><p className="font-medium">Supabase</p><p className="mt-1 text-sm text-[var(--muted)]">Fuente de verdad</p></div><span className="text-sm text-[var(--success)]">Guardado</span></div><div className="flex items-center justify-between p-5"><div><p className="font-medium">Apple Health</p><p className="mt-1 text-sm text-[var(--muted)]">Última recepción {time(appleHealth?.updated_at ?? null)}</p></div><span className={`text-sm ${appleHealth ? "text-[var(--success)]" : "text-[var(--muted)]"}`}>{appleHealth ? "Conectado" : "Sin datos"}</span></div><div className="flex items-center justify-between p-5"><div><p className="font-medium">Planificación</p><p className="mt-1 text-sm text-[var(--muted)]">Última comprobación {time(latestInbound?.completed_at ?? null)}</p></div><span className={`text-sm ${latestInbound?.status === "failed" ? "text-[var(--warning)]" : "text-[var(--success)]"}`}>{latestInbound?.status === "failed" ? "Revisar" : "Actualizada"}</span></div><div className="flex items-center justify-between p-5"><div><p className="font-medium">Resultados</p><p className="mt-1 text-sm text-[var(--muted)]">Última sincronización {time(latestOutbound?.completed_at ?? null)}</p></div><span className={`text-sm ${pending.length ? "text-[var(--warning)]" : "text-[var(--success)]"}`}>{pending.length ? `${pending.length} pendiente${pending.length === 1 ? "" : "s"}` : "Al día"}</span></div></section>
      {reconciled ? <p className="mt-5 rounded-2xl bg-[color:var(--success)]/10 p-4 text-sm text-[var(--success)]">{reconciled} sesiones históricas reconciliadas y sincronizadas.</p> : null}
      <section className="card mt-5 p-5"><p className="font-medium">Histórico de fuerza del Sheet</p><p className="mt-2 text-sm leading-6 text-[var(--muted)]">Importa Full Body A/B, enlaza las sesiones con su planificación y actualiza AI_DATA y AI_WEEKLY. Puedes repetirlo sin duplicar registros.</p><form action={reconcileLegacyStrength}><button className="secondary-button mt-5" type="submit">Reconciliar Full Body A/B</button></form></section>
      {pending.length ? <section className="card mt-5 p-5"><p className="font-medium">Sincronización pendiente</p><p className="mt-2 text-sm leading-6 text-[var(--muted)]">Tus datos están guardados en Supabase. Google Sheets puede reintentarse sin perder información.</p><form action={retryGoogleSync}><button className="primary-button mt-5" type="submit">Reintentar</button></form></section> : null}
      <form action={signOut}><button className="mt-6 min-h-12 w-full text-[var(--muted)]" type="submit">Cerrar sesión</button></form>
    </main>
  );
}
