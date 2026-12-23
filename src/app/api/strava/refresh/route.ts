import { NextResponse } from "next/server";
import { stravaConfig } from "@/lib/strava/client";
import { REFRESH_AFTER_DAYS, syncStrava } from "@/lib/strava/sync";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

/**
 * Daily task: Strava data may not be kept for more than a week without checking it
 * again, even when nobody opens the app. It is safe in the open: it only touches
 * connections that are due, and says nothing about them.
 */
export async function GET() {
  if (!stravaConfig()) return NextResponse.json({ ok: true });
  const admin = createAdminClient();
  const due = new Date(Date.now() - REFRESH_AFTER_DAYS * 86_400_000).toISOString();
  const recently = new Date(Date.now() - 3_600_000).toISOString();
  const { data, error } = await admin.from("strava_connections").select("user_id")
    .or(`refreshed_at.is.null,refreshed_at.lt.${due}`).or(`synced_at.is.null,synced_at.lt.${recently}`).limit(10);
  if (error) {
    console.error("[strava/refresh] failed", { message: error.message });
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  await Promise.allSettled(data.map(({ user_id: userId }) => syncStrava(admin, userId)));
  return NextResponse.json({ ok: true });
}
