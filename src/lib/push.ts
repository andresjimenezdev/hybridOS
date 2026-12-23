import { generateVAPIDKeys, sendNotification } from "web-push";
import { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;
type Subscription = { endpoint: string; p256dh: string; auth: string };

const PUSH_HOSTS = ["push.apple.com", "fcm.googleapis.com", "push.services.mozilla.com", "notify.windows.com"];

/** The server calls this address, so only the browsers' own push services are accepted. */
export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 1000 || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === "https:" && !url.port && PUSH_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
}

/** Made once and kept in the database, so there is nothing to configure. */
export async function pushKeys(admin: Admin) {
  const read = () => admin.from("push_keys").select("public_key,private_key").maybeSingle();
  const { data, error } = await read();
  if (error) throw new Error("Could not read the push keys.");
  if (data) return data as { public_key: string; private_key: string };
  const { publicKey, privateKey } = generateVAPIDKeys();
  await admin.from("push_keys").upsert({ id: true, public_key: publicKey, private_key: privateKey }, { onConflict: "id", ignoreDuplicates: true });
  const { data: created } = await read();
  if (!created) throw new Error("Could not create the push keys.");
  return created as { public_key: string; private_key: string };
}

export async function sendPush(admin: Admin, userId: string, message: { title: string; body: string; tag: string }) {
  const [keys, { data }] = await Promise.all([
    pushKeys(admin),
    admin.from("push_subscriptions").select("endpoint,p256dh,auth").eq("user_id", userId),
  ]);
  const subject = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "hybridos.invalid"}`;
  await Promise.all(((data ?? []) as Subscription[]).map(async ({ endpoint, p256dh, auth }) => {
    try {
      await sendNotification({ endpoint, keys: { p256dh, auth } }, JSON.stringify(message), {
        TTL: 60, urgency: "high", timeout: 10_000, vapidDetails: { subject, publicKey: keys.public_key, privateKey: keys.private_key },
      });
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      // Gone: the app was removed from that phone, or alerts were turned off there.
      if (status === 404 || status === 410) await admin.from("push_subscriptions").delete().eq("endpoint", endpoint);
      else console.error("[push] send failed", { host: new URL(endpoint).hostname, status: status ?? null });
    }
  }));
}
