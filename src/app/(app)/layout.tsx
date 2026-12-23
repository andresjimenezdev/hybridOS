import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AppNavigation } from "@/components/app-navigation";
import { createClient } from "@/lib/supabase/server";
import { currentUserId } from "@/lib/supabase/user";

export default async function AuthenticatedLayout({ children }: Readonly<{ children: ReactNode }>) {
  const supabase = await createClient();
  // Without a session row level security returns nothing, so both can run at once.
  const [userId, { data: activeSession }] = await Promise.all([
    currentUserId(supabase),
    supabase.from("strength_sessions").select("id").eq("status", "in_progress").limit(1).maybeSingle(),
  ]);
  if (!userId) redirect("/login");

  return (
    <div className="min-h-dvh">
      <AppNavigation hasActiveSession={Boolean(activeSession)} />
      <div className="mx-auto w-full max-w-2xl px-6 pb-[calc(2.5rem+env(safe-area-inset-bottom))] pt-6">{children}</div>
    </div>
  );
}
