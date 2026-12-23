"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { invitePath } from "@/lib/invite";
import { createClient } from "@/lib/supabase/server";

export type AcceptState = { error?: string };

export async function acceptInvite(token: string, _state: AcceptState, formData: FormData): Promise<AcceptState> {
  const path = invitePath(token);
  const name = String(formData.get("name") ?? "").trim().slice(0, 60);
  if (!path || !name) return { error: "Escribe tu nombre." };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?invite=${token}`);
  const { error } = await supabase.rpc("accept_plan_invite", {
    invite_token: token, display_name: name, with_cardio: formData.get("include_cardio") === "on",
  });
  if (error) {
    console.error("[invite/accept] RPC failed", { userId: user.id, code: error.code, message: error.message });
    return { error: "No se ha podido aceptar. Puede que el enlace haya caducado o ya se haya usado." };
  }
  revalidatePath("/", "layout");
  redirect("/hoy");
}
