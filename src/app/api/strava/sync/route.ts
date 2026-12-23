import { NextResponse } from "next/server";
import { stravaConfig } from "@/lib/strava/client";
import { syncStrava } from "@/lib/strava/sync";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { currentUserId } from "@/lib/supabase/user";

export const maxDuration = 60;

export async function POST(request: Request) {
  const supabase = await createClient();
  const userId = await currentUserId(supabase);
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!stravaConfig()) return NextResponse.json({ connected: false, added: 0, changed: 0 });
  try {
    return NextResponse.json(await syncStrava(createAdminClient(), userId, { manual: new URL(request.url).searchParams.has("manual") }));
  } catch {
    return NextResponse.json({ error: "Strava unavailable" }, { status: 503 });
  }
}
