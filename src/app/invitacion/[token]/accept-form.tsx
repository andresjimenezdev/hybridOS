"use client";

import { useActionState } from "react";
import { acceptInvite, type AcceptState } from "./actions";

export function AcceptForm({ token, leader, replaces }: { token: string; leader: string; replaces: string | null }) {
  const [state, formAction, pending] = useActionState<AcceptState, FormData>(acceptInvite.bind(null, token), {});
  return (
    <form action={formAction} className="card mt-8 space-y-4 p-5">
      <label className="block text-sm font-medium">Tu nombre
        <input autoComplete="given-name" className="field mt-2" maxLength={60} name="name" required />
      </label>
      <label className="flex min-h-11 items-center justify-between gap-4">Incluir también cardio y movilidad
        <input className="h-6 w-6 shrink-0 accent-white" defaultChecked name="include_cardio" type="checkbox" />
      </label>
      {replaces ? <p className="text-sm leading-6 text-[var(--warning)]">Ahora sigues a {replaces}. Al aceptar pasarás a seguir a {leader}.</p> : null}
      {state.error ? <p className="text-sm leading-6 text-[var(--danger)]" role="alert">{state.error}</p> : null}
      <button className="primary-button w-full" disabled={pending} type="submit">{pending ? "Preparando tu semana…" : "Seguir la rutina"}</button>
    </form>
  );
}
