import type { createClient } from "@/lib/supabase/server";

/**
 * Id from the verified token. With asymmetric signing keys this needs no
 * network round-trip, unlike getUser; row level security still guards the data.
 */
export async function currentUserId(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data } = await supabase.auth.getClaims();
  return data?.claims.sub ?? null;
}
