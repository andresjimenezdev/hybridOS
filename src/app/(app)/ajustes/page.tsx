import Link from "next/link";
import { redirect } from "next/navigation";
import { cancelInvite, createInvite, endFollow, leaveStrava, reconcileLegacyStrength, retryGoogleSync, setActivitySharing, setFollowCardio } from "./actions";
import { signOut } from "@/app/auth/actions";
import { StravaSync } from "@/components/strava-sync";
import { stravaConfig } from "@/lib/strava/client";
import { ExportData } from "@/components/export-data";
import { RestAlerts } from "@/components/rest-alerts";
import { Icon } from "@/components/icon";
import { SectionHeading } from "@/components/section-heading";
import { ShareInvite } from "@/components/share-invite";
import { SubmitButton } from "@/components/submit-button";
import { ownsSheet, sheetOwnerId } from "@/lib/google/owner";
import { createClient } from "@/lib/supabase/server";
import { currentUserId } from "@/lib/supabase/user";

type Follow = { follower_id: string; leader_id: string; leader_name: string; follower_name: string; include_cardio: boolean; leader_shares: boolean; follower_shares: boolean };
const stravaMessages: Record<string, string> = {
  ok: "Strava conectado. Tus carreras ya están en HybridOS.",
  pendiente: "Strava conectado. Las carreras llegarán en cuanto Strava responda.",
  fuera: "Strava desconectado. Se han borrado las carreras importadas.",
  cancelado: "No se ha conectado Strava. Si has pulsado Autorizar, puede que la app haya llegado a su límite de personas.",
  permiso: "Falta el permiso para ver tus actividades. Vuelve a conectar y déjalo marcado.",
  caducado: "La conexión ha caducado. Vuelve a intentarlo desde aquí.",
  usado: "Esa cuenta de Strava ya está conectada a otra persona en HybridOS.",
  error: "Strava no ha respondido bien. Vuelve a intentarlo en unos minutos.",
};
type SyncLog = { id: string; direction: string; entity_type: string; status: string; attempted_at: string | null; completed_at: string | null; error_message: string | null };

function time(value: string | null) {
  return value ? new Intl.DateTimeFormat("es-ES", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" }).format(new Date(value)) : "Nunca";
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ reconciled?: string; strava?: string }> }) {
  const { reconciled, strava: stravaResult } = await searchParams;
  const supabase = await createClient();
  const [userId, { data }, { data: appleHealth }, { data: followData }, { data: invite }, { data: strava }] = await Promise.all([
    currentUserId(supabase),
    supabase.from("sync_log").select("id,direction,entity_type,status,attempted_at,completed_at,error_message")
      .order("created_at", { ascending: false }).limit(30),
    supabase.from("health_metrics").select("updated_at").eq("source", "apple_health")
      .order("updated_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("plan_follows").select("follower_id,leader_id,leader_name,follower_name,include_cardio,leader_shares,follower_shares").order("created_at"),
    supabase.from("plan_invites").select("token,leader_name,expires_at").gt("expires_at", new Date().toISOString()).maybeSingle(),
    supabase.from("strava_connections").select("athlete_name,synced_at,last_error").maybeSingle(),
  ]);
  if (!userId) redirect("/login");
  const owner = ownsSheet(userId);
  const follows = (followData ?? []) as Follow[];
  const following = follows.find((follow) => follow.follower_id === userId);
  const followers = follows.filter((follow) => follow.leader_id === userId);
  const logs = (data ?? []) as SyncLog[];
  const latestInbound = logs.find((log) => log.direction === "inbound");
  const latestOutbound = logs.find((log) => log.direction === "outbound");
  const pending = logs.filter((log) => log.direction === "outbound" && log.status !== "success");
  return (
    <main>
      <SectionHeading action={<Link aria-label="Volver a Salud" className="icon-button" href="/salud"><Icon name="close" size={20} /></Link>} title="Ajustes" />
      <section aria-labelledby="share-title">
        <h2 className="mb-3 text-[1.0625rem] font-medium" id="share-title">Compartir rutina</h2>
        {following ? (
          <div className="card mb-2.5 p-5">
            <p className="font-medium">Sigues la rutina de {following.leader_name}</p>
            <p className="mt-1 text-sm leading-6 text-[var(--muted)]">Esta semana y la siguiente se copian en tu plan al abrir Hoy. {following.include_cardio ? "Incluye cardio y movilidad." : "Solo fuerza."}</p>
            <div className="mt-4 grid gap-2"><form action={setFollowCardio.bind(null, !following.include_cardio)}><SubmitButton className="secondary-button w-full" pendingLabel="Guardando…">{following.include_cardio ? "Copiar solo fuerza" : "Copiar también cardio y movilidad"}</SubmitButton></form><form action={endFollow.bind(null, userId)}><SubmitButton className="min-h-11 w-full text-[var(--danger)]" pendingLabel="Guardando…">Dejar de seguir</SubmitButton></form></div>
          </div>
        ) : null}
        {followers.length ? <ul className="mb-2.5 space-y-2">{followers.map((follow) => <li className="row-pill justify-between" key={follow.follower_id}><span className="min-w-0 truncate">{follow.follower_name} <span className="text-[var(--muted)]">sigue tu rutina</span></span><form action={endFollow.bind(null, follow.follower_id)}><button aria-label={`Dejar de compartir con ${follow.follower_name}`} className="-my-2 min-h-11 px-2 text-[var(--danger)]" type="submit">Quitar</button></form></li>)}</ul> : null}
        <div className="card p-5">
          {invite ? (
            <><p className="mb-4 text-[0.9375rem] leading-6 text-[#c8c8c8]">Tu enlace sirve para una persona y caduca el {time(invite.expires_at)}.</p><ShareInvite path={`/invitacion/${invite.token}`} /><form action={cancelInvite}><button className="mt-1 min-h-11 w-full text-[var(--muted)]" type="submit">Anular enlace</button></form></>
          ) : (
            <form action={createInvite}><p className="text-[0.9375rem] leading-6 text-[#c8c8c8]">Invita a alguien y tus entrenamientos se copiarán cada semana en su plan. No verá tus pesos ni tus datos de salud.</p><label className="mt-4 block text-sm">Tu nombre, para que sepa quién le invita<input autoComplete="given-name" className="field mt-2" defaultValue={followers[0]?.leader_name} maxLength={60} name="name" required /></label><SubmitButton className="secondary-button mt-4 w-full" pendingLabel="Creando…">Crear enlace de invitación</SubmitButton></form>
          )}
        </div>
      </section>
      {follows.length ? <section aria-labelledby="activity-title" className="mt-8">
        <h2 className="mb-3 text-[1.0625rem] font-medium" id="activity-title">Días de entreno</h2>
        <div className="card divide-y divide-[var(--line)]">{follows.map((follow) => {
          const leading = follow.leader_id === userId;
          const name = leading ? follow.follower_name : follow.leader_name;
          const [mine, theirs] = leading ? [follow.leader_shares, follow.follower_shares] : [follow.follower_shares, follow.leader_shares];
          return <div className="p-5" key={follow.follower_id}><p className="font-medium">{name}</p><p className="mt-1 text-sm leading-6 text-[var(--muted)]">{mine && theirs ? "En Semana veis qué días ha entrenado cada uno, sin pesos ni resultados." : mine ? `Falta que ${name} lo active en sus Ajustes.` : theirs ? `${name} quiere compartir contigo qué días entrena. Actívalo para veros.` : "Podéis ver qué días entrena cada uno, sin pesos ni resultados. Tenéis que activarlo los dos."}</p><form action={setActivitySharing.bind(null, follow.follower_id, !mine)}><SubmitButton className="secondary-button mt-4 w-full" pendingLabel="Guardando…">{mine ? "Dejar de compartir mis días" : "Compartir mis días"}</SubmitButton></form></div>;
        })}</div>
      </section> : null}
      <h2 className="mb-3 mt-8 text-[1.0625rem] font-medium">Entreno</h2>
      <RestAlerts />
      {stravaConfig() || strava || owner ? <section aria-labelledby="strava-title" className="mt-2.5">
        <div className="card p-5">
          <h3 className="font-medium" id="strava-title">Strava</h3>
          {stravaResult && stravaMessages[stravaResult] ? <p className={`mt-2 text-sm leading-6 ${["ok", "fuera"].includes(stravaResult) ? "text-[var(--success)]" : "text-[var(--warning)]"}`} role="status">{stravaMessages[stravaResult]}</p> : null}
          {strava ? (
            <>
              <p className="mt-1 text-sm leading-6 text-[var(--muted)]">{strava.athlete_name ? `Conectado como ${strava.athlete_name}. ` : ""}Última comprobación: {time(strava.synced_at)}. Tus carreras aparecen al abrir Hoy; solo las ves tú y no pasan a la hoja de Google.</p>
              {strava.last_error ? <p className="mt-2 text-sm text-[var(--warning)]">La última comprobación ha fallado. Se volverá a intentar sola.</p> : null}
              <StravaSync />
              <form action={leaveStrava}><SubmitButton className="mt-1 min-h-11 w-full text-[var(--danger)]" pendingLabel="Desconectando…">Desconectar y borrar sus carreras</SubmitButton></form>
            </>
          ) : stravaConfig() ? (
            <><p className="mt-1 text-sm leading-6 text-[var(--muted)]">Importa tus carreras del último año y las nuevas al abrir la app. Si tenías una planificada ese día, se marca como hecha.</p><a className="mt-4 inline-flex min-h-13 w-full items-center justify-center rounded-[1.125rem] bg-[#fc5200] font-medium text-white" href="/api/strava/connect">Conectar con Strava</a></>
          ) : <p className="mt-1 text-sm leading-6 text-[var(--muted)]">Para conectarlo faltan las variables STRAVA_CLIENT_ID y STRAVA_CLIENT_SECRET en Vercel.</p>}
        </div>
      </section> : null}
      {owner ? <>
      <h2 className="mb-3 mt-8 text-[1.0625rem] font-medium">Conexiones</h2>
      <section className="card divide-y divide-[var(--line)]"><div className="flex items-center justify-between p-5"><div><p className="font-medium">Supabase</p><p className="mt-1 text-sm text-[var(--muted)]">Fuente de verdad</p></div><span className="text-sm text-[var(--success)]">Guardado</span></div><div className="flex items-center justify-between p-5"><div><p className="font-medium">Apple Health</p><p className="mt-1 text-sm text-[var(--muted)]">Última recepción {time(appleHealth?.updated_at ?? null)}</p></div><span className={`text-sm ${appleHealth ? "text-[var(--success)]" : "text-[var(--muted)]"}`}>{appleHealth ? "Conectado" : "Sin datos"}</span></div><div className="flex items-center justify-between p-5"><div><p className="font-medium">Planificación</p><p className="mt-1 text-sm text-[var(--muted)]">Última comprobación {time(latestInbound?.completed_at ?? null)}</p></div><span className={`text-sm ${latestInbound?.status === "failed" ? "text-[var(--warning)]" : "text-[var(--success)]"}`}>{latestInbound?.status === "failed" ? "Revisar" : "Actualizada"}</span></div><div className="flex items-center justify-between p-5"><div><p className="font-medium">Resultados</p><p className="mt-1 text-sm text-[var(--muted)]">Última sincronización {time(latestOutbound?.completed_at ?? null)}</p></div><span className={`text-sm ${pending.length ? "text-[var(--warning)]" : "text-[var(--success)]"}`}>{pending.length ? `${pending.length} pendiente${pending.length === 1 ? "" : "s"}` : "Al día"}</span></div></section>
      {reconciled ? <p className="mt-5 rounded-2xl bg-[color:var(--success)]/10 p-4 text-sm text-[var(--success)]">{reconciled} sesiones históricas reconciliadas y sincronizadas.</p> : null}
      <section className="card mt-5 p-5"><p className="font-medium">Histórico de fuerza del Sheet</p><p className="mt-2 text-sm leading-6 text-[var(--muted)]">Importa Full Body A/B, enlaza las sesiones con su planificación y actualiza AI_DATA y AI_WEEKLY. Puedes repetirlo sin duplicar registros.</p><form action={reconcileLegacyStrength}><button className="secondary-button mt-5" type="submit">Reconciliar Full Body A/B</button></form></section>
      {pending.length ? <section className="card mt-5 p-5"><p className="font-medium">Sincronización pendiente</p><p className="mt-2 text-sm leading-6 text-[var(--muted)]">Tus datos están guardados en Supabase. Google Sheets puede reintentarse sin perder información.</p><form action={retryGoogleSync}><button className="primary-button mt-5" type="submit">Reintentar</button></form></section> : null}
      </> : !sheetOwnerId() ? <p className="card mt-5 p-5 text-sm leading-6 text-[var(--warning)]">Google Sheets está en pausa: falta la variable HYBRIDOS_USER_ID en Vercel. Si la hoja es tuya, su valor es <span className="break-all">{userId}</span>.</p> : null}
      <h2 className="mb-3 mt-8 text-[1.0625rem] font-medium">Tus datos</h2>
      <ExportData />
      <form action={signOut}><button className="mt-6 min-h-12 w-full text-[var(--muted)]" type="submit">Cerrar sesión</button></form>
    </main>
  );
}
