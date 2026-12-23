import type { StravaActivity } from "./activities";

const PER_PAGE = 200;
const MAX_PAGES = 10;
const TIMEOUT_MS = 15_000;
const SCOPE = "activity:read_all";

export type Tokens = { access_token: string; refresh_token: string; expires_at: number };
type Athlete = { id: number; firstname?: string | null; lastname?: string | null };

/** The person no longer lets the app in, so what was imported has to go too. */
export class StravaRevoked extends Error {}

export function stravaConfig() {
  const id = process.env.STRAVA_CLIENT_ID?.trim();
  const secret = process.env.STRAVA_CLIENT_SECRET?.trim();
  // Strava moves its addresses during 2027: a variable is enough to follow.
  return id && secret ? { id, secret, site: process.env.STRAVA_SITE_URL ?? "https://www.strava.com", api: process.env.STRAVA_API_URL ?? "https://www.strava.com/api/v3" } : null;
}

function config() {
  const values = stravaConfig();
  if (!values) throw new Error("Strava is not configured.");
  return values;
}

export function authorizeUrl(redirectUri: string, state: string) {
  const { id, site } = config();
  return `${site}/oauth/authorize?${new URLSearchParams({ client_id: id, redirect_uri: redirectUri, response_type: "code", approval_prompt: "auto", scope: SCOPE, state })}`;
}

export function canReadActivities(scope: string) {
  return scope.split(/[\s,]+/).some((item) => item === "activity:read" || item === SCOPE);
}

async function requestTokens(values: Record<string, string>) {
  const { id, secret, site } = config();
  const response = await fetch(`${site}/oauth/token`, { method: "POST", body: new URLSearchParams({ client_id: id, client_secret: secret, ...values }), signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (response.ok) return await response.json() as Tokens & { athlete?: Athlete };
  const body = await response.json().catch(() => null) as { errors?: Array<{ resource?: string }> } | null;
  // Wrong app credentials also fail here, and must not look like a person leaving.
  if (values.grant_type === "refresh_token" && body?.errors?.some((item) => item.resource === "RefreshToken")) throw new StravaRevoked();
  throw new Error(`Strava token request failed (${response.status}).`);
}

export function exchangeCode(code: string) {
  return requestTokens({ grant_type: "authorization_code", code });
}

export function refreshTokens(refreshToken: string): Promise<Tokens> {
  return requestTokens({ grant_type: "refresh_token", refresh_token: refreshToken });
}

export async function listActivities(accessToken: string, since: Date) {
  const { api } = config();
  const activities: StravaActivity[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const query = new URLSearchParams({ after: String(Math.floor(since.getTime() / 1000)), per_page: String(PER_PAGE), page: String(page) });
    const response = await fetch(`${api}/athlete/activities?${query}`, { headers: { authorization: `Bearer ${accessToken}` }, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`Strava activities request failed (${response.status}).`);
    const items = await response.json() as StravaActivity[];
    activities.push(...items);
    if (!items.length) return activities;
  }
  // Runs missing from the list are deleted, so a cut list must never pass for a full one.
  throw new Error("Strava returned more activities than expected.");
}

export async function revoke(refreshToken: string) {
  const { id, secret, site } = config();
  const response = await fetch(`${site}/oauth/revoke`, {
    method: "POST", headers: { authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}` },
    body: new URLSearchParams({ token: refreshToken, token_type_hint: "refresh_token" }), signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Strava revoke failed (${response.status}).`);
}
