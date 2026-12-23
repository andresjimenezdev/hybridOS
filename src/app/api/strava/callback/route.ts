import { NextResponse, type NextRequest } from "next/server";
import { canReadActivities, exchangeCode } from "@/lib/strava/client";
import { syncStrava } from "@/lib/strava/sync";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { currentUserId } from "@/lib/supabase/user";

export const maxDuration = 60;
const HISTORY_DAYS = 365;

export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const finish = (result: string) => {
    const response = NextResponse.redirect(`${origin}/ajustes?strava=${result}`);
    response.cookies.delete({ name: "strava_state", path: "/api/strava" });
    return response;
  };
  const userId = await currentUserId(await createClient());
  if (!userId) return NextResponse.redirect(`${origin}/login`);
  const state = request.cookies.get("strava_state")?.value;
  // Without this check someone else's Strava could be attached to this account.
  if (!state || state !== searchParams.get("state")) return finish("caducado");
  const code = searchParams.get("code");
  if (!code) return finish("cancelado");
  if (!canReadActivities(searchParams.get("scope") ?? "")) return finish("permiso");

  const admin = createAdminClient();
  try {
    const { athlete, ...tokens } = await exchangeCode(code);
    if (!athlete) throw new Error("Strava did not say who the athlete is.");
    const { data: previous } = await admin.from("strava_connections").select("athlete_id").eq("user_id", userId).maybeSingle();
    if (previous && Number(previous.athlete_id) !== athlete.id) await admin.from("cardio_sessions").delete().eq("user_id", userId).eq("external_source", "strava");
    const { error } = await admin.from("strava_connections").upsert({
      user_id: userId, athlete_id: athlete.id, athlete_name: [athlete.firstname, athlete.lastname].filter(Boolean).join(" ") || null,
      access_token: tokens.access_token, refresh_token: tokens.refresh_token, expires_at: new Date(tokens.expires_at * 1000).toISOString(),
      import_since: new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString(), synced_at: null, refreshed_at: null, last_error: null,
    });
    if (error) {
      if (error.code === "23505") return finish("usado");
      throw new Error(error.message);
    }
  } catch (error) {
    console.error("[strava/callback] failed", { userId, message: error instanceof Error ? error.message : "unknown" });
    return finish("error");
  }
  // Connected either way: a failed first import is tried again when Hoy opens.
  const imported = await syncStrava(admin, userId, { manual: true }).catch(() => null);
  return finish(imported ? "ok" : "pendiente");
}
