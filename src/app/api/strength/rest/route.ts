import { after, NextResponse } from "next/server";
import { sendPush } from "@/lib/push";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { currentUserId } from "@/lib/supabase/user";

// The function waits for the rest to end, so longer rests get no alert.
export const maxDuration = 300;
const MAX_REST_SECONDS = 285;

/** One timer per person: starting another, or extending it, replaces the one before. */
export async function POST(request: Request) {
  const userId = await currentUserId(await createClient());
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => null) as { seconds?: unknown } | null;
  const seconds = Number(body?.seconds);
  if (!Number.isFinite(seconds) || seconds <= 0) return NextResponse.json({ error: "Invalid rest" }, { status: 400 });

  const admin = createAdminClient();
  if (seconds > MAX_REST_SECONDS) {
    await admin.from("rest_timers").delete().eq("user_id", userId);
    return NextResponse.json({ scheduled: false });
  }
  const endsAt = new Date(Date.now() + seconds * 1000).toISOString();
  const { error } = await admin.from("rest_timers").upsert({ user_id: userId, ends_at: endsAt });
  if (error) return NextResponse.json({ error: "Save failed" }, { status: 500 });
  after(async () => {
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    const { data } = await admin.from("rest_timers").delete().eq("user_id", userId).eq("ends_at", endsAt).select("user_id");
    if (data?.length) await sendPush(admin, userId, { title: "Descanso terminado", body: "A por la siguiente serie.", tag: "rest" });
  });
  return NextResponse.json({ scheduled: true });
}

export async function DELETE() {
  const userId = await currentUserId(await createClient());
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await createAdminClient().from("rest_timers").delete().eq("user_id", userId);
  return NextResponse.json({ cancelled: true });
}
