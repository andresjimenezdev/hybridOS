import { NextResponse } from "next/server";
import { isPushEndpoint, pushKeys } from "@/lib/push";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { currentUserId } from "@/lib/supabase/user";

const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });

export async function GET() {
  if (!await currentUserId(await createClient())) return unauthorized();
  try {
    return NextResponse.json({ publicKey: (await pushKeys(createAdminClient())).public_key });
  } catch (error) {
    console.error("[push] keys unavailable", { message: error instanceof Error ? error.message : "unknown" });
    return NextResponse.json({ error: "Push unavailable" }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const userId = await currentUserId(await createClient());
  if (!userId) return unauthorized();
  const body = await request.json().catch(() => null) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const { p256dh, auth } = body?.keys ?? {};
  if (!isPushEndpoint(body?.endpoint) || typeof p256dh !== "string" || typeof auth !== "string" || p256dh.length > 200 || auth.length > 100) {
    return NextResponse.json({ error: "Invalid subscription" }, { status: 400 });
  }
  // The same phone can change hands: the alert belongs to whoever is signed in.
  const { error } = await createAdminClient().from("push_subscriptions").upsert({ endpoint: body.endpoint, user_id: userId, p256dh, auth });
  return error ? NextResponse.json({ error: "Save failed" }, { status: 500 }) : NextResponse.json({ saved: true });
}

export async function DELETE(request: Request) {
  const userId = await currentUserId(await createClient());
  if (!userId) return unauthorized();
  const body = await request.json().catch(() => null) as { endpoint?: unknown } | null;
  if (typeof body?.endpoint !== "string") return NextResponse.json({ error: "Invalid subscription" }, { status: 400 });
  const { error } = await createAdminClient().from("push_subscriptions").delete().eq("endpoint", body.endpoint).eq("user_id", userId);
  return error ? NextResponse.json({ error: "Save failed" }, { status: 500 }) : NextResponse.json({ saved: true });
}
