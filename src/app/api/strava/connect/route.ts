import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { authorizeUrl, stravaConfig } from "@/lib/strava/client";
import { createClient } from "@/lib/supabase/server";
import { currentUserId } from "@/lib/supabase/user";

export async function GET(request: NextRequest) {
  const { origin } = request.nextUrl;
  if (!await currentUserId(await createClient())) return NextResponse.redirect(`${origin}/login`);
  if (!stravaConfig()) return NextResponse.redirect(`${origin}/ajustes?strava=config`);
  const state = randomBytes(24).toString("base64url");
  const response = NextResponse.redirect(authorizeUrl(`${origin}/api/strava/callback`, state));
  response.cookies.set("strava_state", state, { httpOnly: true, secure: origin.startsWith("https:"), sameSite: "lax", path: "/api/strava", maxAge: 600 });
  return response;
}
