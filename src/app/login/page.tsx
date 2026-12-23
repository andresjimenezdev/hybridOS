import Link from "next/link";
import { invitePath } from "@/lib/invite";
import { LoginForm } from "./login-form";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ invite?: string; new?: string }> }) {
  const { invite, new: isNew } = await searchParams;
  const token = invitePath(invite) ? invite! : null;
  return (
    <main className="mx-auto min-h-dvh w-full max-w-md px-5 py-[max(2rem,env(safe-area-inset-top))] sm:px-8 sm:py-16">
      <Link className="text-sm text-[var(--muted)]" href={token ? `/invitacion/${token}` : "/"}>Volver</Link>
      <p className="eyebrow mt-14">HybridOS</p>
      <h1 className="mt-3 page-title">Tu espacio personal.</h1>
      <p className="mt-3 text-sm leading-6 text-[var(--muted)]">{token ? "Entra o crea tu cuenta para aceptar la invitación." : "Acceso privado mediante Supabase Auth."}</p>
      <LoginForm invite={token} startWithSignUp={Boolean(token && isNew)} />
    </main>
  );
}
