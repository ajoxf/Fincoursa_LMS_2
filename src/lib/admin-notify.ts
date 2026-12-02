import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email/send";
import { messageEmail } from "@/lib/email/templates";

/** Everyone with the admin role, plus ADMIN_ALERT_EMAIL (comma-separated) and any extra addresses given. Lower-cased, no repeats. */
export async function adminRecipients(extra: (string | null | undefined)[] = []): Promise<string[]> {
  const db = createAdminClient();
  const { data: roles } = await db.from("user_roles").select("user_id").eq("role", "admin");
  const ids = (roles ?? []).map((r) => r.user_id);
  const { data: admins } = ids.length ? await db.from("profiles").select("email").in("id", ids) : { data: [] as { email: string | null }[] };
  const fromEnv = (process.env.ADMIN_ALERT_EMAIL ?? "").split(",").map((e) => e.trim());
  return [...new Set([...(admins ?? []).map((a) => a.email), ...fromEnv, ...extra]
    .filter((e): e is string => Boolean(e && e.includes("@"))).map((e) => e.toLowerCase()))];
}

/**
 * Emails every admin about something that happened on the site (a sign-up, a payment, a review).
 * `kind` + `ref` make it once-only: calling it again for the same event sends nothing.
 */
export async function notifyAdmins(o: {
  kind: string; ref: string; subject: string; heading: string; body: string;
  cta?: { label: string; url: string }; extra?: (string | null | undefined)[];
}) {
  const to = await adminRecipients(o.extra);
  const t = messageEmail({ subject: o.subject, heading: o.heading, body: o.body, cta: o.cta ?? null, footer: "Automatic notification from fincoursa.com." });
  for (const email of to) {
    await sendEmail({ ...t, to: email, template: `admin_${o.kind}`, ref: `${o.ref}:${email}` }).catch((e) => console.error(`[admin-notify] ${o.kind}`, e));
  }
}
