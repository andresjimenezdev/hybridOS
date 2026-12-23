import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AppNavigation } from "@/components/app-navigation";
import { createClient } from "@/lib/supabase/server";

export default async function AuthenticatedLayout({ children }: Readonly<{ children: ReactNode }>) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) redirect("/login");
  const { data: activeSession } = await supabase.from("strength_sessions")
    .select("id")
    .eq("status", "in_progress")
    .limit(1)
    .maybeSingle();

  return (
    <div className="min-h-dvh">
      <AppNavigation hasActiveSession={Boolean(activeSession)} />
      <div className="mx-auto w-full max-w-2xl px-6 pb-[calc(2.5rem+env(safe-area-inset-bottom))] pt-6">{children}</div>
    </div>
  );
}
