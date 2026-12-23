import type { Metadata } from "next";
import Link from "next/link";
import { AcceptForm } from "./accept-form";
import { invitePath } from "@/lib/invite";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Invitación", robots: { index: false }, referrer: "no-referrer" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const supabase = await createClient();
  const [{ data: leader }, { data: { user } }] = await Promise.all([
    invitePath(token) ? supabase.rpc("plan_invite_leader", { invite_token: token }) : { data: null },
    supabase.auth.getUser(),
  ]);
  const [{ data: invite }, { data: follow }] = user && leader ? await Promise.all([
    supabase.from("plan_invites").select("id").eq("token", token).maybeSingle(),
    supabase.from("plan_follows").select("leader_name").eq("follower_id", user.id).maybeSingle(),
  ]) : [{ data: null }, { data: null }];

  return (
    <main className="mx-auto min-h-dvh w-full max-w-md px-6 py-[max(3.5rem,env(safe-area-inset-top))]">
      <p className="eyebrow">HybridOS</p>
      {!leader ? (
        <><h1 className="page-title mt-3">Este enlace ya no sirve</h1><p className="mt-3 leading-6 text-[var(--muted)]">Ha caducado o ya se ha usado. Pide que te envíen uno nuevo.</p><Link className="secondary-button mt-8 w-full" href={user ? "/hoy" : "/"}>Ir a HybridOS</Link></>
      ) : invite ? (
        <><h1 className="page-title mt-3">Esta es tu invitación</h1><p className="mt-3 leading-6 text-[var(--muted)]">Envía el enlace a quien quieras que siga tu rutina.</p><Link className="secondary-button mt-8 w-full" href="/ajustes">Volver a Ajustes</Link></>
      ) : (
        <>
          <h1 className="page-title mt-3">{leader} te invita a seguir su rutina</h1>
          <ul className="mt-4 list-disc space-y-2 pl-5 leading-6 text-[#c8c8c8] marker:text-[var(--muted)]">
            <li>Sus entrenamientos de cada semana se copian en tu plan.</li>
            <li>Tú pones tus pesos y puedes mover o cancelar cualquier sesión.</li>
            <li>Ninguno ve los pesos, resultados ni datos de salud del otro.</li>
          </ul>
          {user ? <AcceptForm leader={leader} replaces={follow?.leader_name ?? null} token={token} />
            : <div className="mt-8 grid gap-2.5"><Link className="primary-button" href={`/login?invite=${token}&new=1`}>Crear mi cuenta</Link><Link className="secondary-button" href={`/login?invite=${token}`}>Ya tengo cuenta</Link></div>}
        </>
      )}
    </main>
  );
}
